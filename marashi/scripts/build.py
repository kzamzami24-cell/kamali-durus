#!/usr/bin/env python3
"""يبني catalog.json: يصنّف كل مقطع في سلسلة، ثم في باب داخلها، ثم يرتّبه برقمه.

درس جديد على القناة بعنوان معتاد (التسهيل، مختصر البخاري، تفسير سورة…) يأخذ مكانه وحده.
وما لا تعرفه القواعد يظهر في سلسلة «دروس جديدة لم تُصنّف بعد» حتى يُضاف إلى assign في sources.json.
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load = lambda *p: json.load(open(os.path.join(ROOT, *p), encoding='utf-8'))
EN = str.maketrans('٠١٢٣٤٥٦٧٨٩', '0123456789')
AR = str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩')
ar = lambda n: str(n).translate(AR)

CATS = [('tafsir', 'التفسير'), ('hadith', 'الحديث وعلومه'), ('fiqh', 'الفقه وقواعده'),
        ('aqida', 'العقيدة'), ('dawra', 'الدورات العلمية'), ('misc', 'لقاءات ومواعظ')]
SERIES = {  # المعرّف: (العنوان، التصنيف، نبذة)
    'baqara': ('تفسير الفاتحة والبقرة', 'tafsir', ''),
    'mufassal': ('تفسير سور من محمد إلى الحديد', 'tafsir', 'محمد والفتح والحجرات والنجم والقمر والرحمن والواقعة والحديد'),
    'bukhari': ('مختصر صحيح البخاري للقرطبي', 'hadith', ''),
    'bulugh': ('شرح بلوغ المرام', 'hadith', ''),
    'mustalah': ('لقاءات مصطلح الحديث', 'hadith', 'لقاءان تفاعليان مع طلاب معهد العلامة ابن عثيمين'),
    'tashil': ('التسهيل في الفقه للبعلي', 'fiqh', ''),
    'manar': ('منار السبيل في شرح الدليل', 'fiqh', ''),
    'mayyit': ('أحكام الميت', 'fiqh', 'مساق منصة زادي'),
    'rihlat': ('أحكام الرحلات والصيد', 'fiqh', 'مساق منصة زادي'),
    'akhsar': ('شرح أخصر المختصرات', 'fiqh', 'نصيب الشيخ من دورة النخبة بجدة: المجالس ٧ إلى ١٢'),
    'kafi': ('شرح الكافي ودروس فقهية ١٤٣٣هـ', 'fiqh', ''),
    'qawaid': ('القواعد الفقهية', 'fiqh', 'الدرس الثاني غير منشور في القناة'),
    'usul3': ('شرح ثلاثة الأصول', 'aqida', ''),
    'kashf': ('شرح كشف الشبهات', 'aqida', ''),
    'taybah': ('التعليق على الأصول الثلاثة', 'aqida', 'مجالس الطيبين، قناة طيبة الفضائية'),
    'dawra14': ('الدورة العلمية الرابعة عشرة ١٤٣٥هـ', 'dawra', 'جامع العلامة ابن عثيمين'),
    'dawra13': ('الدورة العلمية الثالثة عشرة ١٤٣٤هـ', 'dawra', 'جامع ابن سند الغامدي'),
    'uthaymin': ('مع شيخه ابن عثيمين', 'misc', 'سيرته ومواقفه وما رواه الشيخ عنه'),
    'mutafarriqat': ('كلمات وفوائد متفرقة', 'misc', ''),
    'new': ('دروس جديدة لم تُصنّف بعد', 'misc', ''),
}
SURAS = ('الفاتحة البقرة آل_عمران النساء المائدة الأنعام الأعراف الأنفال التوبة يونس هود يوسف الرعد إبراهيم الحجر النحل الإسراء الكهف مريم طه '
         'الأنبياء الحج المؤمنون النور الفرقان الشعراء النمل القصص العنكبوت الروم لقمان السجدة الأحزاب سبأ فاطر يس الصافات ص الزمر غافر فصلت '
         'الشورى الزخرف الدخان الجاثية الأحقاف محمد الفتح الحجرات ق الذاريات الطور النجم القمر الرحمن الواقعة الحديد المجادلة الحشر الممتحنة الصف '
         'الجمعة المنافقون التغابن الطلاق التحريم الملك القلم الحاقة المعارج نوح الجن المزمل المدثر القيامة الإنسان المرسلات النبأ النازعات عبس '
         'التكوير الانفطار المطففين الانشقاق البروج الطارق الأعلى الغاشية الفجر البلد الشمس الليل الضحى الشرح التين العلق القدر البينة الزلزلة '
         'العاديات القارعة التكاثر العصر الهمزة الفيل قريش الماعون الكوثر الكافرون النصر المسد الإخلاص الفلق الناس').replace('_', '\u00a0').split(' ')


def norm(t):
    t = re.sub(r'[\u064b-\u065f\u0670\u0640\u200e\u200f]', '', t or '').translate(EN).replace('\u00a0', ' ')
    t = re.sub('[إأآ]', 'ا', t).replace('ة', 'ه').replace('ى', 'ي')
    return re.sub(r'\s+', ' ', t).strip()


SURA_N = [(norm(s), i + 1, s.replace('\u00a0', ' ')) for i, s in enumerate(SURAS)]
U = ['', 'اول|واحد|حادي', 'ثاني', 'ثالث', 'رابع', 'خامس', 'سادس', 'سابع', 'ثامن', 'تاسع', 'عاشر']


def ordinal(n):
    m = re.search(r'الدرس (.+)', n)
    if not m: return None
    for i in range(1, 11):
        m2 = re.search(rf'\bال(?:{U[i]})\b(.*)', m.group(1))
        if m2:
            rest = m2.group(1)
            return i + (10 if re.match(r' عشر\b', rest) else 20 if ' والعشرون' in rest else 0)
    return 20 if 'العشرون' in m.group(1) else None


def number(n):
    """رقم الدرس داخل بابه."""
    o = ordinal(n)
    if o: return o
    m = re.search(r'(\d+)', n)
    return int(m.group(1)) if m else None


def strip_name(t):
    t = re.sub(r'\s*[|/\-–]*\s*(?:لفضيلة\s*)?(?:الشيخ|الشيح|ش\.?)\s*[:/]?\s*صالح (?:بن مصلح )?المرعشي.*$', '', t)
    return re.sub(r'\s+', ' ', t.replace('ـ', '').replace('‏', '')).strip(' |-–')


FIX = [('الاقرار', 'الإقرار'), ('العده', 'العدة'), ('الأطعمه', 'الأطعمة'), ('اليع ', 'البيع '), ('واداب', 'وآداب'), ('ومقدمه', 'ومقدمة'),
       ('الاخلاق', 'الأخلاق'), ('الادب', 'الأدب'), ('من من ', 'من '), ('الفاتحه', 'الفاتحة'), ('الدرس الاول', 'الدرس الأول'), ('الاصول', 'الأصول'), (' و ال', ' وال')]


def pretty(t):
    """يوحّد الإملاء والأقواس والأرقام: «كتاب الجامع [ باب الادب ] 3» ← «باب الأدب (٣)»"""
    for a, b in FIX: t = t.replace(a, b)
    t = re.sub(r'كتاب الجامع\s*(?=[\[{(])', '', t)
    t = re.sub(r'[\[\]{}]', ' ', t)
    t = re.sub(r'\(\s*([0-9]+)\s*\)|(?<![0-9(])([0-9]+)(?![0-9)])', lambda m: f'({ar(m.group(1) or m.group(2))})', t)
    t = re.sub(r'(?<=[\u0621-\u064a])\s+(?=الدرس ال)', ': ', t) if ':' not in t else t
    return re.sub(r'\s+', ' ', t).strip()


def tafsir(t):
    n = norm(t)
    m = re.search(r'سوره (.+)', n)
    if not m: return None
    hit = next(((i, s) for k, i, s in SURA_N if re.match(re.escape(k) + r'(?![\u0621-\u064a])', m.group(1))), None)
    if not hit: return None
    i, s = hit
    nums = [int(x) for x in re.findall(r'\d+', m.group(1))]
    if 'مراجعه' in n: label, a = f'سورة {s}: مراجعة الحزب الأول', None
    elif len(nums) >= 2: label, a = f'سورة {s}: الآيات {ar(nums[0])}–{ar(nums[1])}', nums[0]
    elif nums and 'نهايه' in n: label, a = f'سورة {s}: من الآية {ar(nums[0])} إلى آخرها', nums[0]
    elif nums: label, a = f'سورة {s}: الآية {ar(nums[0])}', nums[0]
    else: label, a = strip_name(re.sub(r'^تفسير\s*سوره? ', 'سورة ', t)), None
    if 'الدرس' in n: label = f'سورة {s}: ' + n[n.index('الدرس'):]
    if i <= 2: sid = 'baqara'
    elif 47 <= i <= 57: sid = 'mufassal'
    else:
        sid = f'sura{i}'
        SERIES.setdefault(sid, (f'تفسير سورة {s}', 'tafsir', ''))
    return sid, f'سورة {s}', a, label, i


MANAR = [('كتاب الحج والأضحية', r'الحج\b|السعي|الطواف|الفديه|الفوات|الاضحيه|جزاء الصيد'),
         ('كتاب الجهاد', 'الجهاد'), ('كتاب البيع', r'البيع|البيوع|اليع\b'),
         ('الإجارة وما يتبعها إلى اللقيط', r'الاجاره|المسابقه|العاريه|الغصب|الشفعه|الوديعه|احياء الموات|الجعاله|اللقطه|اللقيط'),
         ('كتاب الوقف', 'الوقف'), ('كتاب الوصايا', 'الوصايا'), ('كتاب الفرائض', 'الفرائض'), ('كتاب العتق', 'العتق'),
         ('كتاب النكاح', 'النكاح'), ('الخلع والطلاق', 'الخلع|الطلاق'), ('كتاب الظهار', 'الظهار'), ('كتاب اللعان', 'اللعان'),
         ('كتاب العدة', 'العده'), ('كتاب الرضاع', 'الرضاع'), ('كتاب النفقات', 'النفقات'), ('كتاب الجنايات', 'الجنايات'),
         ('كتاب الديات', 'الديات'), ('كتاب الحدود', 'الحدود'), ('كتاب الأطعمة', 'الاطعمه'), ('كتاب الصيد والذبائح', 'الصيد'),
         ('كتاب الأيمان', 'الايمان'), ('كتاب القضاء', 'القضاء'), ('كتاب الشهادات', 'الشهادات'), ('كتاب الإقرار', 'الاقرار')]
MANAR_ORDER = ['كتاب الطهارة'] + [m[0] for m in MANAR]
BULUGH = [('كتاب الأيمان والنذور', 'الايمان والنذور'), ('كتاب القضاء والشهادات', 'القضاء|الشهادات|الدعوي'), ('كتاب العتق', 'العتق'),
          ('الجامع: باب الزهد والورع', 'الزهد'), ('الجامع: باب البر والصلة', 'البر و ?الصله'), ('الجامع: باب الأدب', 'الادب|الاداب'),
          ('الجامع: باب الترهيب من مساوئ الأخلاق', 'الترهيب'), ('الجامع: باب الترغيب في مكارم الأخلاق', 'مكارم'), ('الجامع: باب الذكر والدعاء', 'الذكر و ?الدعاء')]
BULUGH_ORDER = ['كتاب الطلاق', 'كتاب الرضاع', 'كتاب الأيمان والنذور', 'كتاب القضاء والشهادات', 'كتاب العتق', 'الجامع: باب الأدب',
                'الجامع: باب البر والصلة', 'الجامع: باب الزهد والورع', 'الجامع: باب الترهيب من مساوئ الأخلاق',
                'الجامع: باب الترغيب في مكارم الأخلاق', 'الجامع: باب الذكر والدعاء']


def chapters(rest):
    """باب الدرس من عنوان مثل: كتاب الأطعمة(٤)|كتاب العقيقة(١)"""
    parts = [re.sub(r'\s*\(.*?\)', '', p).strip() for p in rest.split('|') if p.strip()]
    first = re.split(r' و(?=كتاب|باب|مقدمة)', parts[0])[0] if parts else ''
    return re.sub(r'^(?:نهاية|بداية|مقدمة) ', '', first)


ALIAS = {'كتاب مناقب الصحابة': 'كتاب فضائل الصحابة', 'صلاة الخوف والعيدين': 'العيدين والوتر والكسوف وقصر الصلاة', 'كتاب الوتر والاستسقاء': 'العيدين والوتر والكسوف وقصر الصلاة',
         'كتاب الكسوف': 'العيدين والوتر والكسوف وقصر الصلاة', 'حكم قصر الصلاة في السفر': 'العيدين والوتر والكسوف وقصر الصلاة',
         'باب دعاء التهجد': 'العيدين والوتر والكسوف وقصر الصلاة', 'مقدمة': 'المقدمة', 'فصل في عذر ترك الجمعة والجماعة': 'باب صلاة الجماعة'}


def classify(t):
    """(السلسلة، الباب، رقم الترتيب، العنوان المعروض، رتبة الباب)"""
    n, clean = norm(t), strip_name(t)
    for key, sid in (('مختصر صحيح البخاري', 'bukhari'), ('التسهيل في الفقه', 'tashil')):
        if key in n:
            m = re.search(r'\((\d+)\)', n)
            if not m:
                label = re.sub(r'^.*?(?=باب|كتاب)', '', clean) or clean
                return sid, None, None, label, None
            rest = clean.split('|', 1)[1] if '|' in clean else clean
            sec = chapters(rest)
            if re.match(r'\d', norm(sec)) or not sec: sec = None
            if sec and rest.startswith('نهاية كتاب الصلاة'): sec = 'العيدين والوتر والكسوف وقصر الصلاة'
            label = re.sub(r'\s*\((\S+?)\)', r' (\1)', rest).replace('|', '، ')
            k = re.search(r'\((\d+)\)', norm(rest)) if sec and rest.startswith(('كتاب', 'باب', 'فصل')) else None
            return sid, ALIAS.get(sec, sec), int(m.group(1)), label, int(k.group(1)) if k and sec not in ALIAS else None
    if ('تفسير' in n and 'سوره' in n) or n.startswith('سوره '):
        r = tafsir(t)
        if r: return r
    if 'القواعد الفقهيه' in n: return 'qawaid', '', number(n), 'القواعد الفقهية: الدرس ' + ar(number(n) or ''), None
    if 'ثلاثه الاصول' in n: return 'usul3', '', number(n), clean, None
    if 'كشف الشبهات' in n: return 'kashf', '', number(n), clean, None
    if 'منار السبيل' in n or 'منارالسبيل' in n or re.match(r'(?:كتاب|باب|كتـ)', n) or re.search('الحج|السعي|قول المؤلف|الشهادات', n):
        manar = 'منار' in n
        if not manar:
            for sec, pat in BULUGH:
                if re.search(pat, n):
                    return 'bulugh', sec, number(re.sub(r'^.*(?:\[ باب|\] )', '', n)) if 'الجامع' in n else number(n), clean.replace(' }', ' ]'), None
        body = re.sub(r'^.*?(?:منار ?السبيل)(?: في شرح الدليل)?\s*(?=كتاب|باب)', '', clean) if manar else clean
        for sec, pat in MANAR:
            if re.search(pat, norm(body)):
                body = re.sub(r'\s*(?=الدرس )', ': ', body, count=1) if 'الدرس' in body else body
                body = re.sub(r'\s*-?\s*(?:من )?شرح منار السبيل\s*-?', '', body)
                sub = re.match(r'باب (\S+)', norm(body))
                return 'manar', sec, None if sec.startswith(('الإجارة', 'كتاب الحج', 'الخلع')) else number(norm(body)), body, None
        if manar: return 'manar', 'دروس أخرى', None, body, None
    return 'new', '', None, clean, None


# أقسام الكتب الكبيرة: (القسم، أول باب فيه). كل باب يتبع آخر قسم بدأ قبله، فالباب الجديد يأخذ مكانه وحده.
GROUPS = {
    'bukhari': [('الوحي والإيمان والعلم', 'المقدمة'), ('العبادات', 'كتاب الطهارة'), ('المعاملات', 'كتاب البيوع'), ('الجهاد والأنبياء والمناقب', 'كتاب الجهاد والسير'),
                ('المغازي', 'كتاب السير والمغازي'), ('التفسير وفضائل القرآن', 'كتاب التفسير'), ('النكاح والطلاق', 'كتاب النكاح'), ('الأطعمة والطب واللباس', 'كتاب الأطعمة'),
                ('الآداب والرقائق', 'كتاب الأدب'), ('الأيمان والحدود', 'كتاب الأيمان والنذور'), ('الفتن والأحكام والاعتصام', 'كتاب التعبير')],
    'manar': [('العبادات', 'كتاب الطهارة'), ('المعاملات', 'كتاب البيع'), ('الأسرة', 'كتاب النكاح'), ('الجنايات والحدود', 'كتاب الجنايات'), ('الأطعمة والأيمان', 'كتاب الأطعمة'), ('القضاء', 'كتاب القضاء')],
    'tashil': [('المقدمة', 'المقدمة'), ('الطهارة', 'كتاب الطهارة'), ('الصلاة', 'كتاب الصلاة'), ('الجنائز', 'كتاب الجنائز'), ('الزكاة', 'كتاب الزكاة'), ('الصيام', 'كتاب الصيام')],
    'bulugh': [('الأحكام', 'كتاب الطلاق'), ('كتاب الجامع', 'الجامع: باب الأدب')],
}


def short(t, sec, i):
    """(الرقم الظاهر على مربع الدرس، ما في العنوان زيادةً على اسم الباب ورقمه)"""
    m = re.match(r'سورة .+?: (?:الآيات |الآية |من الآية )(\S+)(.*)$', t)
    if m: return m.group(1) + (' إلى آخرها' if 'آخرها' in m.group(2) else ''), ''
    num, rest = None, t
    m = re.search(r'\(([٠-٩]+)\)', rest) or re.search(r'(?:١٤٣٥هـ: )?(?:المجلس|: الدرس) ([٠-٩]+)', rest)
    if m: num, rest = m.group(1), rest.replace(m.group(0), '', 1)
    else:
        o = ordinal(norm(t))
        if o:
            num = ar(o); rest = re.sub(r':? ?الدرس ال\S+(?: عشر\b| والعشرون)?', '', rest)
    for h in (sec, sec.replace('كتاب البيع', 'كتاب البيوع'), sec.split(': ')[-1], sec.replace('فضائل', 'مناقب'), sec.replace('الأدب', 'الآداب')):
        if h and rest.startswith(h): rest = rest[len(h):]; break
    rest = re.sub(r'\s+', ' ', rest).strip(' :،')
    if rest in ('مقدمة', 'شرح منار السبيل', sec.split(': ')[-1], sec.split(': ')[-1].replace('كتاب', 'باب'), 'باب الآداب'): rest = ''
    if rest == '(بلا رقم)': return '–', 'بلا رقم'
    if re.fullmatch(r'\([^()]*\)', rest): rest = rest[1:-1]
    if sec.startswith('سورة'):     # بين نطاقات الآيات لا يصح رقم مجرد
        return ('مراجعة', rest.replace('مراجعة ', '')) if 'مراجعة' in rest else ('الدرس ' + (num or ar(i)), rest)
    return num or ar(i), rest


def main():
    src, raw, fixed = load('data', 'sources.json'), load('data', 'raw.json'), load('data', 'titles.json')
    excl, assign = src['exclude'], src['assign']
    V, rows = {}, []        # rows: (series, sec, no, seq, v)

    def add(sid, sec, no, v, t, d, ch=None, seq=None, rank=None):
        if v in V or v in excl: return
        V[v] = {'t': fixed.get(v) or pretty(t), 'd': d, **({'c': ch} if ch else {})}
        rows.append({'s': sid, 'sec': sec, 'no': no, 'seq': len(rows) if seq is None else seq, 'v': v, 'rank': rank})

    last = {}               # آخر (باب، رقم) في كل سلسلة: يرثه الدرس الخالي من الرقم
    for x in raw['official']:
        v, t = x['v'], x['t']
        sid, sec, no, label, rank = classify(t)
        if v in assign:
            sid, sec, *r = assign[v]; no = r[0] if r else None
            label = strip_name(t)
        if sid in ('bukhari', 'tashil') and sec is None and sid in last: sec = last[sid][0]
        if no is None:
            no = last[sid][1] if sid in last and last[sid][0] == sec else 0
        last[sid] = (sec, no)
        add(sid, sec, no, v, label, x['d'], rank=rank)
    latest = [x['v'] for x in raw['official'] if x['v'] in V][-30:][::-1]

    for pid, cfg in src['playlists'].items():
        items = raw['playlists'].get(pid, [])
        if cfg.get('reverse'): items = items[::-1]
        days = {}
        for x in items:
            if cfg['must'] not in x['t']: continue
            n, sec = norm(x['t']), ''
            if cfg['series'] == 'dawra14':
                m = re.search(r'(?:ليوم (\S+) )?\s*(\d+) شعبان', n)
                day = int(m.group(2)); days[day] = days.get(day, 0) + 1
                label = f'{ar(day)} شعبان ١٤٣٥هـ: المجلس {ar(days[day])}'; no = day
                if 'التفسير' in n: label += ' (التفسير)'
                sec = f'{ar(day)} شعبان'
            else:
                label, no = strip_name(x['t']), 0
            add(cfg['series'], sec, no, x['v'], label, x['d'], cfg['channel'])
    for x in src['videos']:
        add(x['s'], x.get('sec', ''), number(norm(x['t'])) if x['s'] == 'bulugh' else x.get('no', 0), x['v'], x['t'], x['d'], x['ch'])

    out = []
    for sid in list(SERIES):
        rs = [r for r in rows if r['s'] == sid]
        if not rs: continue
        title, cat, note = SERIES[sid]
        if sid in ('bukhari', 'tashil'): rs.sort(key=lambda r: (r['no'], r['seq']))
        secs = {}
        for r in rs: secs.setdefault(r['sec'], []).append(r)
        names = list(secs)
        order = {'manar': MANAR_ORDER, 'bulugh': BULUGH_ORDER}.get(sid)
        if order: names.sort(key=lambda s: order.index(s) if s in order else 99)
        elif sid in ('baqara', 'mufassal'): names.sort(key=lambda s: secs[s][0]['rank'] or 0)
        S = []
        for s in names:
            if sid in ('bukhari', 'tashil'):      # رقم الدرس في بابه أضبط من رقمه في السلسلة؛ والخالي منه يتبع ما قبله
                k = 0
                for r in secs[s]:
                    k = r['no'] = r['rank'] or k or 0
            g = sorted(secs[s], key=lambda r: r['no']) if sid in ('bukhari', 'tashil') else sorted(secs[s], key=lambda r: (r['no'], r['seq']))
            vs = [r['v'] for r in g]
            for i, v in enumerate(vs, 1):
                V[v]['n'], x = short(V[v]['t'], s or title, i)
                if x: V[v]['x'] = x
            S.append({'t': s, 'v': vs})
        starts, cur = {b: a for a, b in GROUPS.get(sid, [])}, None
        for x in S:
            cur = starts.get(x['t'], cur)
            if cur: x['g'] = cur
        vids = [v for s in S for v in s['v']]
        out.append({'id': sid, 'title': title, 'cat': cat, 'note': note, 'secs': S, 'videos': vids,
                    'official': any('c' not in V[v] for v in vids)})
    rank = {k: i for i, (k, _) in enumerate(CATS)}
    out.sort(key=lambda s: (rank[s['cat']], s['id'] == 'new', -len(s['videos'])))
    cat = {'updated': raw['fetched'], 'channel': src['official'], 'categories': [{'id': k, 'title': t} for k, t in CATS],
           'schedule': src.get('schedule', []), 'series': out, 'videos': V, 'latest': latest}
    json.dump(cat, open(os.path.join(ROOT, 'catalog.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'سلاسل {len(out)}، دروس {len(V)}، ساعات {sum(x["d"] for x in V.values()) / 3600:.0f}، غير مصنّف {sum(r["s"] == "new" for r in rows)}')


if __name__ == '__main__': main()
