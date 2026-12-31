/* دروس الشيخ صالح المرعشي — واجهة متابعة الدروس (بدون أي مكتبات) */
(() => {
'use strict';

const KEY = 'marashi.v1';
const DONE_AT = 0.92;              // نسبة المشاهدة التي يُعدّ بعدها الدرس مكتملًا
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');

let CAT = null;                    // الفهرس
let BY_ID = {};                    // السلاسل بالمعرّف
let SERIES_OF = {};                // المقطع -> السلسلة
let S = load();                    // حالة المستخدم

/* ---------------- التخزين ---------------- */
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.p) return Object.assign({ p: {}, seen: {}, last: null, theme: null, rate: 1 }, s);
  } catch (e) {}
  return { p: {}, seen: {}, last: null, theme: null, rate: 1, fresh: true };
}
let saveT = 0;
function save(now) {
  clearTimeout(saveT);
  const w = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  now ? w() : (saveT = setTimeout(w, 300));
  if (typeof cloudPush === 'function') cloudPush();
}

/* ---------------- أدوات ---------------- */
const nf = new Intl.NumberFormat('ar-EG');
const n = x => nf.format(x);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmtDur(s) {
  s = Math.round(s || 0); if (!s) return '';
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
function fmtHours(s) {
  const h = s / 3600;
  if (h >= 1) return `${n(Math.round(h * 10) / 10)} ساعة`;
  return `${n(Math.max(1, Math.round(s / 60)))} دقيقة`;
}
function normAr(t) {
  return String(t || '').replace(/[ؐ-ًؚ-ٰٟـ]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
}
const cleanTitle = t => t || '';
function dur(v) { return (S.p[v] && S.p[v].d) || (CAT.videos[v] && CAT.videos[v].d) || 0; }
function frac(v) {
  const p = S.p[v]; if (!p) return 0;
  if (p.done) return 1;
  const d = p.d || dur(v);
  return d ? Math.min(1, (p.t || 0) / d) : 0;
}
function seriesStats(s) {
  let sum = 0, done = 0, started = 0, total = 0, watched = 0;
  for (const v of s.videos) {
    const f = frac(v); sum += f; if (f >= 1) done++; if (f > 0) started++;
    const d = dur(v); total += d; watched += d * f;
  }
  return { pct: s.videos.length ? sum / s.videos.length : 0, done, started, total, watched, count: s.videos.length };
}
function dial(pct, label) {
  const c = 2 * Math.PI * 44;
  return `<div class="dial"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="trk" cx="50" cy="50" r="44" fill="none" stroke-width="9"/>${pct ? `<circle class="fil" cx="50" cy="50" r="44" fill="none" stroke-width="9" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/>` : ''}</svg><div><b>${pctTxt(pct)}</b><small>${label}</small></div></div>`;
}
const lessonsN = k => k === 1 ? 'درس واحد' : k === 2 ? 'درسان' : `${n(k)} ${k % 100 >= 3 && k % 100 <= 10 ? 'دروس' : k % 100 > 10 ? 'درسًا' : 'درس'}`;
const pctTxt = p => `${n(p > 0 && p < .1 ? Math.max(.1, Math.floor(p * 1000) / 10) : Math.floor(p * 100))}٪`;
function toast(msg, actLabel, act) {
  const t = $('#toast'); t.textContent = msg;
  if (actLabel) {
    const b = document.createElement('button'); b.className = 'toast-act'; b.textContent = actLabel;
    b.onclick = () => { t.classList.remove('show'); act(); }; t.appendChild(b);
  }
  t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), actLabel ? 6000 : 2600);
}
const catTitle = id => (CAT.categories.find(c => c.id === id) || {}).title || '';
function isNew(v) { const f = S.seen[v]; return f && f > 1 && Date.now() - f < 21 * 864e5 && !S.p[v]; }

/* ---------------- المزامنة عبر حساب Google (Firebase) ---------------- */
const CLOUD = { ready: false, user: null, db: null, ref: null, pushT: 0, applying: false, lastPushed: '' };
const FB_V = '10.12.2';
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
function mergeProgress(a, b) {
  // لكل درس: الأحدث تعديلًا هو الذي يُعتمد
  const out = Object.assign({}, a);
  for (const [v, x] of Object.entries(b || {})) {
    const y = out[v];
    if (!y || (x.at || 0) > (y.at || 0)) out[v] = x;
  }
  return out;
}
async function cloudInit() {
  const cfg = window.FIREBASE_CONFIG;
  if (!window.SYNC_ON || !cfg || !cfg.apiKey) { renderCloudBox(); return; }
  try {
    await loadScript(`https://www.gstatic.com/firebasejs/${FB_V}/firebase-app-compat.js`);
    await Promise.all([
      loadScript(`https://www.gstatic.com/firebasejs/${FB_V}/firebase-auth-compat.js`),
      loadScript(`https://www.gstatic.com/firebasejs/${FB_V}/firebase-firestore-compat.js`),
    ]);
    firebase.initializeApp(cfg);
    CLOUD.db = firebase.firestore();
    CLOUD.ready = true;
    firebase.auth().getRedirectResult().catch(e => toast('تعذّر تسجيل الدخول: ' + (e.code || '')));
    firebase.auth().onAuthStateChanged(onAuth);
  } catch (e) { console.warn('cloud init failed', e); }
  renderCloudBox();
}
let unsub = null;
async function onAuth(user) {
  CLOUD.user = user; if (unsub) { unsub(); unsub = null; }
  renderProfile();
  if (!user) return;
  CLOUD.ref = CLOUD.db.collection('marashi').doc(user.uid);
  let first = true;
  unsub = CLOUD.ref.onSnapshot(snap => {
    const d = snap.exists ? snap.data() : {};
    const before = cur && S.p[cur.v] ? S.p[cur.v].at || 0 : 0;
    const merged = mergeProgress(S.p, d.p || {});
    const changed = JSON.stringify(merged) !== JSON.stringify(S.p);
    S.p = merged;
    if (d.name && (!S.name || (d.nameAt || 0) > (S.nameAt || 0))) { S.name = d.name; S.nameAt = d.nameAt || 0; }
    if (!S.name && user.displayName) { S.name = user.displayName; S.nameAt = Date.now(); }
    if (d.last && (!S.last || (d.lastAt || 0) > (S.lastAt || 0))) { S.last = d.last; S.lastAt = d.lastAt; }
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    renderProfile();
    if (changed && CAT) refresh();
    resumeFromCloud(before);
    // ارفع ما عندي مما ليس في السحابة (أول دخول بعد تقدّم محلي)
    const remoteStr = JSON.stringify(d.p || {});
    if (first && JSON.stringify(merged) !== remoteStr) cloudPush(true);
    if (first) toast(`تمت المزامنة مع حسابك${user.displayName ? ' يا ' + user.displayName.split(' ')[0] : ''}`);
    first = false;
  }, e => console.warn('snapshot', e));
}
function cloudPush(now) {
  if (!CLOUD.ref) return;
  // خنق لا تأجيل: أثناء التشغيل يُحفظ كل ثوانٍ، فلو أُعيد ضبط المؤقّت مع كل حفظ لما وصل الموضع إلى السحابة أبدًا
  if (now) { clearTimeout(CLOUD.pushT); CLOUD.pushT = 0; return cloudWrite(); }
  if (CLOUD.pushT) return;
  CLOUD.pushT = setTimeout(() => { CLOUD.pushT = 0; cloudWrite(); }, 8000);
}
function cloudWrite() {
  {
    const payload = { p: S.p, name: S.name || '', nameAt: S.nameAt || 0, last: S.last || null, lastAt: S.lastAt || 0, updated: Date.now() };
    const str = JSON.stringify(payload.p) + payload.name + JSON.stringify(payload.last);
    if (str === CLOUD.lastPushed) return;
    CLOUD.lastPushed = str;
    CLOUD.ref.set(payload).catch(e => { CLOUD.lastPushed = ''; console.warn('push', e); });
  }
}
function resumeFromCloud(before) {
  // بدأتَ الدرس هنا من أوله ثم وصل من جهازك الآخر موضعٌ أحدث: ننتقل إليه
  if (!cur || !YTP || typeof YTP.getCurrentTime !== 'function') return;
  const p = S.p[cur.v];
  if (!p || p.done || (p.at || 0) <= before || Date.now() - cur.started > 60000) return;
  const t = YTP.getCurrentTime();
  if (p.t > t + 15) { YTP.seekTo(Math.floor(p.t - 3), true); toast(`نكمل من ${fmtDur(p.t - 3)} (من جهازك الآخر)`); }
}
function googleSignIn() {
  if (!CLOUD.ready) { toast('المزامنة غير مفعّلة بعد'); return; }
  const prov = new firebase.auth.GoogleAuthProvider();
  prov.setCustomParameters({ prompt: 'select_account' });
  // النافذة المنبثقة أوثق من إعادة التوجيه في المتصفحات التي تحجب تخزين الطرف الثالث (Safari وغيره)
  firebase.auth().signInWithPopup(prov)
    .catch(e => {
      if (e && e.code === 'auth/popup-blocked') return firebase.auth().signInWithRedirect(prov);
      if (e && e.code !== 'auth/popup-closed-by-user') toast('تعذّر تسجيل الدخول: ' + (e.code || ''));
    });
}
function googleSignOut() {
  if (!CLOUD.ready) return;
  cloudPush(true);
  setTimeout(() => firebase.auth().signOut().then(() => { CLOUD.ref = null; toast('خرجت من حسابك. يبقى تقدّمك محفوظًا في هذا الجهاز وفي حسابك.'); renderProfile(); }), 300);
}
function renderCloudBox() {
  const box = document.getElementById('cloudBox'); if (!box) return;
  if (!window.SYNC_ON) { box.innerHTML = ''; return; }
  if (CLOUD.user) {
    box.innerHTML = `<div class="cloud-on">✓ متصل بحسابك: <b>${esc(/@pin\./.test(CLOUD.user.email || '') ? (CLOUD.user.displayName || 'مشترك') : (CLOUD.user.email || CLOUD.user.displayName || ''))}</b><br><small>تقدّمك واسمك يتزامنان تلقائيًا بين كل أجهزتك.</small></div>
      <button type="button" class="btn ghost" id="gOut">تسجيل الخروج</button>`;
    box.querySelector('#gOut').onclick = googleSignOut;
  } else {
    box.innerHTML = `<button type="button" class="btn gbtn" id="gIn"><svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> الدخول بحساب Google</button>
      <small class="muted">لمزامنة تقدّمك واسمك بين الجوال والكمبيوتر.</small>`;
    box.querySelector('#gIn').onclick = googleSignIn;
  }
}
/* ---------------- الاسم والسمة ---------------- */
function renderProfile() { $('#pname').textContent = (S.name || '').trim(); renderCloudBox(); }
const dlg = $('#dataDlg');
$('#profileBtn').onclick = () => { $('#nameInput').value = S.name || ''; dlg.showModal(); };
$('#dlgClose').onclick = () => dlg.close();
$('#nameForm').addEventListener('submit', () => {
  S.name = $('#nameInput').value.trim().slice(0, 40); S.nameAt = Date.now(); save(true); renderProfile(); refresh();
  toast(S.name ? `حيّاك الله يا ${S.name}` : 'حُذف الاسم');
});
renderProfile();
$('#themeBtn').onclick = () => {
  S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = S.theme; save();
};

/* ---------------- الصفحة الرئيسية ---------------- */
let filterCat = 'all', sortBy = 'default';
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
const lastActivity = s => s.videos.reduce((m, v) => Math.max(m, (S.p[v] && S.p[v].at) || 0), 0);
function updatedTxt() {
  try { return new Date(CAT.updated).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; }
}
function resumeTarget() {
  if (!S.last || !CAT.videos[S.last.v]) return null;
  const s = BY_ID[S.last.s] || SERIES_OF[S.last.v];
  if (frac(S.last.v) < 1) return { v: S.last.v, s };
  const nx = s.videos.slice(s.videos.indexOf(S.last.v) + 1).find(v => frac(v) < 1);
  return nx ? { v: nx, s, next: true } : null;
}
function home() {
  let secs = 0, heard = 0, done = 0, total = 0;
  const cats = {};
  for (const s of CAT.series) {
    const st = seriesStats(s), c = cats[s.cat] || (cats[s.cat] = { n: 0, done: 0, sum: 0 });
    secs += st.total; heard += st.watched; done += st.done; total += st.count;
    c.n += st.count; c.done += st.done; c.sum += st.pct * st.count;
  }
  const last = resumeTarget(), at = last && !last.next && S.p[last.v] ? S.p[last.v].t || 0 : 0;
  const active = CAT.series.filter(s => { const p = seriesStats(s); return p.started && p.pct < 1; }).sort((a, b) => lastActivity(b) - lastActivity(a));
  const recent = recentList(), nNew = recent.filter(isNew).length;
  app.innerHTML = `
  <section class="hero">
    <div class="hero-in">
      <div class="hero-tx">
        <h1>الشيخ صالح بن مصلح المرعشي</h1>
        <p>${S.name ? `أهلًا بك يا ${esc(S.name)}. ` : ''}دروسه في التفسير والحديث والفقه والعقيدة، مرتبةً على الكتب والأبواب، ويُحفظ لك موضع توقّفك في كل درس.</p>
        <ul class="facts"><li><b>${n(CAT.series.length)}</b> سلسلة</li><li><b>${n(total)}</b> درس ومقطع</li><li><b>${n(Math.round(secs / 3600))}</b> ساعة</li></ul>
        ${last ? `<button class="resume" data-play="${last.v}" data-s="${last.s.id}"><span class="go">${PLAY}</span><span>
          <small>${last.next ? 'الدرس التالي' : at > 5 ? `أكمل من ${fmtDur(at)}` : 'أكمل'} · ${esc(last.s.title)}</small><b>${esc(CAT.videos[last.v].t)}</b>
          <span class="bar"><i style="width:${frac(last.v) * 100}%"></i></span></span></button>` : `<a class="btn" href="#browse">تصفّح السلاسل</a>`}
      </div>
      <figure class="portrait"><img src="assets/sheikh.jpg" alt="الشيخ صالح بن مصلح المرعشي"></figure>
    </div>
    <div class="plank"></div>
  </section>
  <section class="board" aria-label="إنجازك">
    ${dial(total ? done / total : 0, 'من كل الدروس')}
    <ul class="cats">${CAT.categories.filter(c => cats[c.id]).map(c => { const x = cats[c.id]; return `<li style="--c:var(--c-${c.id})"><span><b>${esc(c.title)}</b><small class="muted">${n(x.done)} من ${n(x.n)}</small></span><div class="bar"><i style="width:${x.sum / x.n * 100}%"></i></div></li>`; }).join('')}</ul>
    <p>${heard > 30 ? `أتممت ${done === 1 ? "درسًا واحدًا" : done === 2 ? "درسين" : lessonsN(done)}، واستمعت إلى ${fmtHours(heard)}.` : 'لم تبدأ بعد. شغّل أي درس وسيُسجَّل تقدّمك هنا تلقائيًا.'}</p>
  </section>
  ${active.length ? `<div class="head"><h2>ما بدأته</h2></div><div class="row">${active.slice(0, 6).map(book).join('')}</div>` : ''}
  ${recent.length ? `<div class="head"><h2>أحدث الدروس</h2><a href="#/new">${nNew ? `${n(nNew)} جديد منذ زيارتك` : 'عرض الكل'}</a></div>
    <ol class="list box">${recent.slice(0, 4).map(v => row(v, SERIES_OF[v])).join('')}</ol>` : ''}
  ${week()}
  <div class="head" id="browse"><h2>كل السلاسل</h2><span class="muted">آخر تحديث: ${updatedTxt()}</span></div>
  <div class="tools"><div class="chips" role="group" aria-label="التصنيفات">
    ${[{ id: 'all', title: 'الكل' }, ...CAT.categories.filter(c => cats[c.id])].map(c => `<button class="chip" data-cat="${c.id}" aria-pressed="${filterCat === c.id}">${esc(c.title)}</button>`).join('')}</div>
    <select id="sortSel" aria-label="ترتيب السلاسل"><option value="default">حسب الفنّ</option><option value="progress">الأكثر إنجازًا</option><option value="size">الأكثر دروسًا</option><option value="short">الأقصر مدة</option></select></div>
  <div id="shelves"></div>`;
  $('#sortSel').value = sortBy; $('#sortSel').onchange = e => { sortBy = e.target.value; shelves(); };
  app.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    filterCat = b.dataset.cat; app.querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); shelves();
  });
  shelves();
}
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function week() {
  const l = (CAT.schedule || []).filter(x => BY_ID[x.s]);
  if (!l.length) return '';
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Riyadh' })).getDay();
  return `<div class="head"><h2>الدروس الأسبوعية</h2><span class="muted">مباشرة عبر زوم</span></div>
    <ul class="week">${l.map(x => `<li class="${x.day === today ? 'on' : ''}" style="--c:var(--c-${BY_ID[x.s].cat})"><a href="#/s/${x.s}"><small>${DAYS[x.day]} ${esc(x.time)}${x.day === today ? ' · اليوم' : ''}</small><b>${esc(BY_ID[x.s].title)}</b></a></li>`).join('')}</ul>`;
}
function shelves() {
  const list = CAT.series.filter(s => filterCat === 'all' || s.cat === filterCat);
  if (sortBy === 'default') {
    $('#shelves').innerHTML = CAT.categories.map(c => {
      const g = list.filter(s => s.cat === c.id);
      return g.length ? `<section class="shelf"><h3>${esc(c.title)}</h3><div class="row">${g.map(book).join('')}</div></section>` : '';
    }).join('');
    return;
  }
  const st = new Map(list.map(s => [s, seriesStats(s)]));
  const by = { progress: (a, b) => st.get(b).pct - st.get(a).pct, size: (a, b) => b.videos.length - a.videos.length, short: (a, b) => st.get(a).total - st.get(b).total }[sortBy];
  $('#shelves').innerHTML = `<div class="row">${list.sort(by).map(book).join('')}</div>`;
}
function book(s) {
  const st = seriesStats(s), nw = s.videos.filter(isNew).length;
  return `<div class="vol" style="--c:var(--c-${s.cat})"><a class="bk" href="#/s/${encodeURIComponent(s.id)}">
    ${nw ? `<span class="tag">${n(nw)} جديد</span>` : ''}<span class="bk-t">${esc(s.title)}</span>
    <small class="note">${lessonsN(st.count)}${st.total ? ' · ' + fmtHours(st.total) : ''}</small>
    <div class="ft"><span><small>${st.pct >= 1 ? 'مكتملة' : st.started ? `أتممت ${n(st.done)}` : 'لم تبدأ'}</small>${st.started ? `<small>${pctTxt(st.pct)}</small>` : ''}</span><div class="bar"><i style="width:${st.pct * 100}%"></i></div></div>
  </a><div class="plank"></div></div>`;
}

/* ---------------- صفحة السلسلة ---------------- */
let OPEN = { id: null, set: new Set() };   // الأبواب المفتوحة، كي لا تنطوي عند تحديث الصفحة
function seriesPage(id) {
  const s = BY_ID[id];
  if (!s) { app.innerHTML = `<div class="empty">لم أجد هذه السلسلة. <a href="#/">العودة إلى الرئيسية</a></div>`; return; }
  const st = seriesStats(s), playingHere = S.last && S.last.s === id && frac(S.last.v) < 1 ? S.last.v : null;
  const nextV = playingHere || s.videos.find(v => frac(v) < 1) || s.videos[0];
  if (OPEN.id !== id) OPEN = { id, set: new Set([Math.max(0, s.secs.findIndex(x => x.v.includes(nextV)))]) };
  let i = 0;
  const srcs = [...new Set(s.videos.map(v => CAT.videos[v].c).filter(Boolean))];
  app.innerHTML = `<a class="crumb" href="#browse">كل السلاسل</a>
  <section class="s-head" style="--c:var(--c-${s.cat})"><div>
    <h1>${esc(s.title)}</h1>
    <p>${s.note ? esc(s.note) + '<br>' : ''}${lessonsN(st.count)}${st.total ? ' · ' + fmtHours(st.total) : ''}${st.started ? ` · أتممت ${n(st.done)}${st.watched ? ` واستمعت إلى ${fmtHours(st.watched)}` : ''}` : ''}</p>
    <div class="acts"><button class="btn" data-play="${nextV}" data-s="${s.id}">${st.pct >= 1 ? 'أعد من البداية' : st.started ? 'تابع السلسلة' : 'ابدأ السلسلة'}</button>
      <button class="btn ghost" data-complete="${esc(s.id)}">${st.pct >= 1 ? 'إلغاء الإتمام' : 'أتممتها كلها'}</button></div>
  </div>${dial(st.pct, 'من السلسلة')}</section>
  ${s.secs.length ? s.secs.map((x, k) => {
    const q = seriesStats({ videos: x.v }), rows = x.v.map(v => row(v, s, ++i)).join('');
    return `<details class="chap ${q.pct >= 1 ? 'full' : ''}" data-k="${k}" ${OPEN.set.has(k) ? 'open' : ''}><summary><b>${esc(x.t)}</b><div class="bar"><i style="width:${q.pct * 100}%"></i></div>
      <small>${q.pct >= 1 ? 'مكتمل' : q.started ? `${n(q.done)} من ${n(q.count)}` : lessonsN(q.count)}</small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9l5 5 5-5 1.400 1.400L12 16.800 5.600 10.400z"/></svg></summary>
      <ol class="list">${rows}</ol><div class="chap-act"><button class="link" data-complete="${esc(s.id)}" data-k="${k}">${q.pct >= 1 ? 'إلغاء إتمام الباب' : 'أتممت هذا الباب'}</button></div></details>`;
  }).join('') : `<ol class="list box">${s.videos.map(v => row(v, s, ++i)).join('')}</ol>`}
  <p class="src">المصدر: ${s.official ? `<a href="https://www.youtube.com/channel/${CAT.channel}" target="_blank" rel="noopener">قناة درر دروس الشيخ صالح المرعشي</a>` : ''}${s.official && srcs.length ? '، ' : ''}${srcs.map(esc).join('، ')}</p>`;
  app.querySelectorAll('.chap').forEach(d => d.addEventListener('toggle', () => { d.open ? OPEN.set.add(+d.dataset.k) : OPEN.set.delete(+d.dataset.k); }));
  markPlaying();
}
function ytUrl(v, t) {
  if (t == null) { const p = S.p[v]; t = p && !p.done && p.t > 5 ? p.t - 3 : 0; }
  return `https://www.youtube.com/watch?v=${encodeURIComponent(v)}${t > 5 ? '&t=' + Math.floor(t) + 's' : ''}`;
}
const YTI = '<svg viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#d31919"/><path d="M11 6v8l7-4z" fill="#fff"/></svg>';
function row(v, s, idx) {
  const x = CAT.videos[v], f = frac(v), p = S.p[v], sub = [];
  if (isNew(v)) sub.push('<span class="new">جديد</span>');
  if (idx == null) sub.push(esc(s.title));
  if (dur(v)) sub.push(fmtDur(dur(v)));
  if (p && !p.done && p.t > 5) sub.push(`توقّفت عند ${fmtDur(p.t)}`);
  return `<li class="ls ${f >= 1 ? 'done' : ''}" data-play="${v}" data-s="${s.id}"><span class="no">${idx == null ? '' : n(idx)}</span>
    <button class="t"><b>${esc(x.t)}</b><small>${sub.join(' · ')}</small></button>
    <a class="yt" data-yt href="${ytUrl(v)}" target="_blank" rel="noopener" aria-label="افتح في يوتيوب">${YTI}</a>
    <button class="tick" data-tick="${v}" aria-pressed="${f >= 1}" aria-label="أتممت هذا الدرس"><span><svg viewBox="0 0 24 24"><path d="M9 16.200l-3.500-3.500L4 14.200l5 5 11-11-1.500-1.400z"/></svg></span></button>
    ${f > 0 && f < 1 ? `<span class="p"><i style="width:${f * 100}%"></i></span>` : ''}</li>`;
}

/* ---------------- الجديد والبحث ---------------- */
function recentList() {
  const l = (CAT.latest || []).filter(v => SERIES_OF[v]), seen = new Set(l);
  return l.concat(Object.keys(CAT.videos).filter(v => !seen.has(v) && isNew(v) && SERIES_OF[v]).sort((a, b) => S.seen[b] - S.seen[a]));
}
function newPage() {
  app.innerHTML = `<div class="head"><h2>أحدث الدروس</h2><span class="muted">آخر تحديث: ${updatedTxt()}</span></div>
    <ol class="list box">${recentList().map(v => row(v, SERIES_OF[v])).join('')}</ol>`;
  markPlaying();
}
function updateNewBadge() {
  const b = $('#newCount'), k = recentList().filter(isNew).length;
  b.textContent = n(k); b.hidden = !k;
}
const LAT = t => t.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function searchPage(q) {
  const words = LAT(normAr(q.trim())).split(/\s+/).filter(Boolean);
  if (!words.length) { location.hash = '#/'; return; }
  const hit = t => { const x = LAT(normAr(t)); return words.every(w => x.includes(w)); };
  const ss = CAT.series.filter(s => hit(s.title)), ls = [];
  for (const s of CAT.series) for (const v of s.videos) if (hit(CAT.videos[v].t) || (!ss.includes(s) && hit(s.title + ' ' + CAT.videos[v].t))) ls.push(v);
  app.innerHTML = `<div class="head"><h2>نتائج «${esc(q)}»</h2><span class="muted">${lessonsN(ls.length)}</span></div>
    ${ss.length ? `<div class="row">${ss.map(book).join('')}</div>` : ''}
    ${ls.length ? `<ol class="list box">${ls.slice(0, 200).map(v => row(v, SERIES_OF[v])).join('')}</ol>` : ''}
    ${!ss.length && !ls.length ? '<div class="empty">لا نتائج. جرّب كلمة أخرى، مثل اسم الكتاب أو السورة.</div>' : ''}`;
  markPlaying();
}
let qT = 0;
$('#q').addEventListener('input', e => {
  clearTimeout(qT); const v = e.target.value;
  qT = setTimeout(() => { location.hash = v.trim() ? '#/q/' + encodeURIComponent(v) : '#/'; }, 250);
});

/* ---------------- التوجيه ---------------- */
function route() {
  if (!CAT) return;
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('/s/')) seriesPage(h.slice(3));
  else if (h.startsWith('/q/')) { const q = h.slice(3); if ($('#q').value !== q) $('#q').value = q; searchPage(q); }
  else if (h === '/new') newPage();
  else if (h === 'browse') { home(); $('#browse')?.scrollIntoView(); return; }
  else { home(); }
  if (!h.startsWith('/q/')) $('#q').value = '';
  document.querySelectorAll('.nav-new').forEach(a => a.classList.toggle('on', h === '/new'));
  updateNewBadge();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
window.addEventListener('hashchange', route);
/* ---------------- النقرات ---------------- */
app.addEventListener('click', e => {
  const comp = e.target.closest('[data-complete]');
  if (comp) {
    e.preventDefault(); e.stopPropagation();
    const s = BY_ID[comp.dataset.complete]; if (!s) return;
    const sec = comp.dataset.k ? s.secs[+comp.dataset.k] : null, vids = sec ? sec.v : s.videos, name = sec ? sec.t : s.title;
    const allDone = vids.every(v => frac(v) >= 1);
    if (allDone && !confirm(`إلغاء إتمام «${name}» وإرجاع كل دروسه غير مكتملة؟`)) return;
    const before = {}; vids.forEach(v => before[v] = S.p[v] ? Object.assign({}, S.p[v]) : null);
    const now = Date.now();
    vids.forEach(v => {
      const p = S.p[v] || (S.p[v] = { t: 0 });
      p.done = !allDone; if (allDone) p.t = 0; p.at = now;
    });
    save(); refresh();
    toast(allDone ? `أُلغي إتمام «${name}»` : `أتممت «${name}»`, 'تراجع', () => {
      for (const [v, p] of Object.entries(before)) { if (p) S.p[v] = p; else delete S.p[v]; }
      save(); refresh();
    });
    return;
  }
  const yt = e.target.closest('[data-yt]');
  if (yt) {                         // يفتح يوتيوب مباشرة (الرابط نفسه) دون تشغيل المشغّل داخل الموقع
    e.stopPropagation();
    const li = yt.closest('[data-play]');
    if (li) { S.last = { v: li.dataset.play, s: li.dataset.s || (SERIES_OF[li.dataset.play] || {}).id }; S.lastAt = Date.now(); save(true); }
    return;
  }
  const tick = e.target.closest('[data-tick]');
  if (tick) {
    e.preventDefault(); e.stopPropagation();
    const v = tick.dataset.tick, p = S.p[v] || (S.p[v] = { t: 0 });
    p.done = !p.done; if (!p.done) p.t = 0; p.at = Date.now(); save();
    refresh(); toast(p.done ? 'أُضيف الدرس إلى ما أتممته' : 'أُلغي تعليم الدرس');
    return;
  }
  const pl = e.target.closest('[data-play]');
  if (pl) { e.preventDefault(); play(pl.dataset.play, pl.dataset.s || (SERIES_OF[pl.dataset.play] || {}).id); }
});
function refresh() {
  const y = window.scrollY;
  route();
  window.scrollTo({ top: y, behavior: 'instant' });
}
/* ---------------- المشغّل ---------------- */
let YTP = null, ytReady = null, cur = null, tick = 0;
function loadYT() {
  if (ytReady) return ytReady;
  ytReady = new Promise(res => {
    window.onYouTubeIframeAPIReady = res;
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
  });
  return ytReady;
}
async function play(v, sid) {
  const s = BY_ID[sid] || SERIES_OF[v];
  cur = { v, s: s ? s.id : null, started: Date.now() };
  const dock = $('#playerDock'); if (dock.hidden) dock.classList.remove('min'); dock.hidden = false;
  $('#pTitle').textContent = cleanTitle(CAT.videos[v]?.t || '');
  $('#pSeries').textContent = s ? s.title : '';
  const p = S.p[v];
  const start = p && !p.done && p.t > 5 ? Math.floor(p.t - 3) : 0;
  S.last = { v, s: cur.s }; S.lastAt = Date.now(); save();
  markPlaying(); updateDoneBtn();
  await loadYT();
  if (!YTP) {
    YTP = new YT.Player('ytPlayer', {
      videoId: v, host: 'https://www.youtube.com',  // youtube.com (لا nocookie) ليصل حساب المشاهد فيعمل اشتراك Premium بلا إعلانات
      playerVars: { start, autoplay: 1, rel: 0, playsinline: 1, modestbranding: 1, hl: 'ar' },
      events: {
        onReady: e => { try { e.target.setPlaybackRate(S.rate || 1); } catch (x) {} e.target.playVideo(); },
        onStateChange: onState,
        onPlaybackRateChange: e => { S.rate = e.data; save(); },
      },
    });
  } else {
    YTP.loadVideoById({ videoId: v, startSeconds: start });
  }
  if (start) toast(`نكمل من ${fmtDur(start)}`);
  clearInterval(tick); tick = setInterval(track, 4000);
}
function track(force) {
  if (!YTP || !cur || typeof YTP.getCurrentTime !== 'function') return;
  const st = YTP.getPlayerState();
  if (!(st === 1 || (force && (st === 2 || st === 3)))) return;
  const t = YTP.getCurrentTime(), d = YTP.getDuration();
  if (!(t > 0)) return;
  const p = S.p[cur.v] || (S.p[cur.v] = { t: 0 });
  p.t = t; if (d) p.d = Math.round(d); p.at = Date.now();
  if (d && t / d >= DONE_AT && !p.done) { p.done = true; toast('أحسنت! أتممت هذا الدرس'); refreshSoft(); }
  $('#pBar').style.width = d ? (t / d * 100) + '%' : 0;
  save();
  liveUpdate();
}
function onState(e) {
  if (e.data === 0 && cur) {      // انتهى
    const p = S.p[cur.v] || (S.p[cur.v] = {}); p.done = true; p.at = Date.now(); save(true);
    refreshSoft();
    const nx = neighbor(1);
    const was = cur;
    if (nx) { toast('ننتقل إلى الدرس التالي…'); setTimeout(() => { if (cur === was && !$('#playerDock').hidden) play(nx, was.s); }, 2500); }
  }
  if (e.data === 2) { track(true); save(true); }
}
function neighbor(dir) {
  if (!cur) return null; const s = BY_ID[cur.s]; if (!s) return null;
  const i = s.videos.indexOf(cur.v); return s.videos[i + dir] || null;
}
function liveUpdate() {
  // تحديث شريط الدرس الحالي دون إعادة رسم الصفحة
  if (!cur) return;
  document.querySelectorAll(`.ls[data-play="${cur.v}"] .p i`).forEach(i => i.style.width = frac(cur.v) * 100 + '%');
}
function refreshSoft() { updateDoneBtn(); refresh(); }
function markPlaying() {
  document.querySelectorAll('.ls.playing').forEach(x => x.classList.remove('playing'));
  if (cur) document.querySelectorAll(`.ls[data-play="${cur.v}"]`).forEach(x => x.classList.add('playing'));
}
function updateDoneBtn() {
  if (!cur) return;
  $('#pDone').textContent = frac(cur.v) >= 1 ? 'أتممته ✓' : 'علّمه مكتملًا';
  $('#pPrev').disabled = !neighbor(-1); $('#pNext').disabled = !neighbor(1);
}
$('#pDone').onclick = () => {
  if (!cur) return; const p = S.p[cur.v] || (S.p[cur.v] = { t: 0 });
  p.done = !p.done; p.at = Date.now(); save(); refreshSoft();
};
$('#pNext').onclick = () => { const v = neighbor(1); if (v) play(v, cur.s); };
$('#pPrev').onclick = () => { const v = neighbor(-1); if (v) play(v, cur.s); };
$('#pMin').onclick = () => $('#playerDock').classList.toggle('min');
$('#pClose').onclick = () => { track(true); save(true); try { YTP && YTP.pauseVideo(); } catch (e) {} $('#playerDock').hidden = true; clearInterval(tick); };
// خيار ثانوي: متابعة الدرس في يوتيوب (أو تطبيقه) من نفس الدقيقة
$('#pYT').onclick = () => {
  if (!cur) return;
  let t = 0; try { t = Math.floor(YTP.getCurrentTime()) || 0; } catch (e) {}
  if (!t) { const p = S.p[cur.v]; t = p && !p.done ? Math.floor(p.t || 0) : 0; }
  track(true); save(true); cloudPush(true);
  try { YTP && YTP.pauseVideo(); } catch (e) {}
  $('#pYT').href = ytUrl(cur.v, t);
};
$('#pMeta').onclick = () => { if (cur && cur.s) location.hash = '#/s/' + encodeURIComponent(cur.s); };
// عند إغلاق الموقع أو الانتقال عنه: احفظ الموضع فورًا محليًا وفي السحابة
const flush = () => { track(true); save(true); cloudPush(true); };
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
/* ---------------- التصدير والاستيراد ---------------- */
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'marashi', version: 1, exported: new Date().toISOString(), name: S.name || '', progress: S.p }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `${S.name ? S.name + '-' : ''}تقدمي-دروس-المرعشي-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text()); if (j.app !== 'marashi') { toast('هذا الملف ليس من موقع دروس المرعشي'); e.target.value = ''; return; }
    const p = j.progress || j.p;
    if (!p || typeof p !== 'object') throw 0;
    let c = 0;
    for (const [v, x] of Object.entries(p)) {
      const mine = S.p[v];
      if (!mine || (x.done && !mine.done) || ((x.t || 0) > (mine.t || 0) && !mine.done)) { S.p[v] = x; c++; }
    }
    if (j.name && !S.name) { S.name = String(j.name).slice(0, 40); renderProfile(); }
    save(true); dlg.close(); refresh(); toast(`استُورد التقدّم (${n(c)} درسًا)`);
  } catch (err) { toast('تعذّرت قراءة الملف'); }
  e.target.value = '';
};
$('#resetBtn').onclick = () => {
  if (!confirm('سيُمسح كل تقدّمك في هذا المتصفّح. هل أنت متأكد؟')) return;
  const now = Date.now();
  for (const v in S.p) S.p[v] = { t: 0, done: false, at: now };
  S.last = null; S.lastAt = now; save(true); dlg.close(); refresh();
};
/* ---------------- التشغيل ---------------- */
const APP_V = '3';
async function checkVersion() {
  try {
    const v = (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim();
    if (v && v !== APP_V && sessionStorage.getItem('marashi.reloaded') !== v) {
      sessionStorage.setItem('marashi.reloaded', v); location.reload();
    }
  } catch (e) {}
}
async function init() {
  checkVersion();
  cloudInit();
  app.innerHTML = `<div class="empty">جارٍ تحميل الدروس…</div>`;
  try {
    const r = await fetch('catalog.json', { cache: 'no-cache' });
    CAT = await r.json();
  } catch (e) {
    app.innerHTML = `<div class="empty">تعذّر تحميل فهرس الدروس. حدّث الصفحة.</div>`; return;
  }
  for (const s of CAT.series) { BY_ID[s.id] = s; for (const v of s.videos) if (!SERIES_OF[v]) SERIES_OF[v] = s; }
  // تسجيل الدروس الجديدة منذ الزيارة السابقة
  const first = S.fresh || !Object.keys(S.seen).length;
  const now = Date.now();
  for (const v in CAT.videos) if (!S.seen[v]) S.seen[v] = first ? 1 : now;
  delete S.fresh; save();
  route();
}
init();
})();
