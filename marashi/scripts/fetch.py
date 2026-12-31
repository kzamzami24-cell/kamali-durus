#!/usr/bin/env python3
"""يجلب من يوتيوب كل مقاطع القناة الرسمية والقوائم المتابَعة إلى data/raw.json.

إن وُجد YT_API_KEY استُعملت YouTube Data API v3، وإلا فـ yt-dlp دون مفتاح.
ما يتعذّر جلبه يبقى على آخر نسخة معروفة، فلا يضيع درس بسبب خطأ عابر.
"""
import json, os, re, subprocess, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, SRC = (os.path.join(ROOT, 'data', f) for f in ('raw.json', 'sources.json'))
KEY = os.environ.get('YT_API_KEY', '').strip()
AR = re.compile('[\u0600-\u06ff]')
HIDDEN = ('Private video', 'Deleted video', '[Private video]', '[Deleted video]')


def log(*a): print(*a, file=sys.stderr, flush=True)


def api(path, **q):
    url = f'https://www.googleapis.com/youtube/v3/{path}?' + urllib.parse.urlencode({'hl': 'ar', **q, 'key': KEY})
    for i in range(3):
        try:
            with urllib.request.urlopen(url, timeout=30) as r: return json.load(r)
        except Exception:
            if i == 2: raise RuntimeError(f'API request failed: {path}') from None
            time.sleep(2 + 3 * i)


def secs(s):
    m = re.match(r'P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?', s or '')
    d, h, mi, se = (int(x or 0) for x in m.groups()) if m else (0,) * 4
    return d * 86400 + h * 3600 + mi * 60 + se


def api_list(pid):
    out, tok = [], None
    while True:
        j = api('playlistItems', part='snippet,contentDetails', playlistId=pid, maxResults=50, **({'pageToken': tok} if tok else {}))
        out += [{'v': i['contentDetails']['videoId'], 't': i['snippet']['title'], 'd': 0} for i in j.get('items', []) if i['snippet']['title'] not in HIDDEN]
        tok = j.get('nextPageToken')
        if not tok: break
    for i in range(0, len(out), 50):
        j = api('videos', part='contentDetails', id=','.join(x['v'] for x in out[i:i + 50]))
        dd = {v['id']: secs(v['contentDetails'].get('duration')) for v in j.get('items', [])}
        for x in out[i:i + 50]: x['d'] = dd.get(x['v'], 0)
    return out


def dl(url):
    # lang=ar: كي يعيد يوتيوب العناوين العربية الأصلية لا المترجمة
    r = subprocess.run(['yt-dlp', '--flat-playlist', '-J', '--no-warnings', '--extractor-args', 'youtube:lang=ar', url],
                       capture_output=True, text=True, timeout=900)
    if r.returncode: raise RuntimeError(r.stderr.strip()[-300:])
    return [{'v': e['id'], 't': e['title'], 'd': int(e.get('duration') or 0)}
            for e in json.loads(r.stdout).get('entries') or [] if e and e.get('id') and e.get('title') and e['title'] not in HIDDEN]


def official(cid):
    """الأقدم رفعًا أولًا."""
    if KEY: return api_list('UU' + cid[2:])[::-1]
    base = f'https://www.youtube.com/channel/{cid}/'
    out = dl(base + 'videos')
    for tab in ('shorts', 'streams'):
        try: out += dl(base + tab)
        except RuntimeError as e:
            if 'does not have' not in str(e): log('!!', tab, e)
    return out[::-1]


def merge(old, new, name):
    """يحفظ الترتيب والمدد والعناوين العربية المعروفة، ويرفض النقص المفاجئ."""
    known = {x['v']: x for x in old}
    if len(new) < 0.9 * len(old):
        log(f'!! {name}: {len(old)} -> {len(new)}، أُبقيت النسخة السابقة'); return old
    for x in new:
        o = known.get(x['v'])
        if o:
            x['d'] = x['d'] or o['d']
            if not AR.search(x['t']) and AR.search(o['t']): x['t'] = o['t']
    fresh = [x for x in new if x['v'] not in known]
    if fresh: log(f'+ {name}: {len(fresh)} جديد')
    return new


def main():
    src = json.load(open(SRC, encoding='utf-8'))
    raw = json.load(open(RAW, encoding='utf-8')) if os.path.exists(RAW) else {'official': [], 'playlists': {}}
    ok = False
    try:
        new = official(src['official'])
        # القناة ترتّب المقاطع القصيرة في تبويب مستقل؛ نُبقي ترتيب المعروف ونضيف الجديد في آخره
        if raw['official']:
            pos = {x['v']: i for i, x in enumerate(raw['official'])}
            new.sort(key=lambda x: pos.get(x['v'], len(pos)))
        raw['official'] = merge(raw['official'], new, 'القناة الرسمية'); ok = True
    except Exception as e:
        log('!! official:', e)
    for pid in src['playlists']:
        try:
            got = api_list(pid) if KEY else dl('https://www.youtube.com/playlist?list=' + pid)
            raw['playlists'][pid] = merge(raw['playlists'].get(pid, []), got, pid)
        except Exception as e:
            log('!!', pid, e)
    if not ok: sys.exit('تعذّر جلب القناة الرسمية')
    raw['fetched'] = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    json.dump(raw, open(RAW, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)


if __name__ == '__main__': main()
