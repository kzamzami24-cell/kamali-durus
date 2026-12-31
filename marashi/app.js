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
  if (h >= .95) { const r = Math.round(h); return r === 1 ? 'ساعة' : r === 2 ? 'ساعتان' : `${n(r)} ${r <= 10 ? 'ساعات' : 'ساعة'}`; }
  return `${n(Math.max(1, Math.round(s / 60)))} دقيقة`;
}
function normAr(t) {
  return String(t || '').replace(/[ؐ-ًؚ-ٰٟـ]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
}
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
function renderProfile() { $('#nameInput').value = S.name || ''; renderCloudBox(); }
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  S.name = $('#nameInput').value.trim().slice(0, 40); S.nameAt = Date.now(); save(true); $('#nameInput').blur(); refresh();
  toast(S.name ? `حيّاك الله يا ${S.name}` : 'حُذف الاسم');
});
renderProfile();
$('#themeBtn').onclick = () => {
  S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = S.theme; save();
};

/* ---------------- الصفحة الرئيسية ---------------- */
const ico = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const PLAY = ico('M7 4v16l13-8z'), GO = ico('M15.500 5.500L9 12l6.500 6.500-1.500 1.500L6 12l8-8z'), OK = ico('M9 16.200l-3.500-3.500L4 14.200l5 5 11-11-1.500-1.400z');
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
const inCat = c => CAT.series.filter(s => s.cat === c);
const liveCats = () => CAT.categories.filter(c => inCat(c.id).length);
const catStats = c => seriesStats({ videos: inCat(c).flatMap(s => s.videos) });
const booksN = k => k === 1 ? 'كتاب واحد' : k === 2 ? 'كتابان' : `${n(k)} ${k <= 10 ? 'كتب' : 'كتابًا'}`;
const setsN = k => k === 1 ? 'سلسلة واحدة' : k === 2 ? 'سلسلتان' : `${n(k)} ${k <= 10 ? 'سلاسل' : 'سلسلة'}`;
const howMany = c => (c === 'dawra' || c === 'misc' || c === 'tafsir' ? setsN : booksN)(inCat(c).length);
const meter = p => `<span class="bar"><i style="width:${p * 100}%"></i></span>`;

const star = (N, R, r, c, rot = 0) => Array.from({ length: 2 * N }, (_, i) => { const a = rot + i * Math.PI / N, q = i % 2 ? r : R; return `${(c + q * Math.cos(a)).toFixed(1)},${(c + q * Math.sin(a)).toFixed(1)}`; }).join(' ');
/* وردة الإنجاز: ست عشرة بتلة تمتلئ بقدر ما أتممت، ولا تكتمل إلا بإتمام الجميع */
function rose(pct) {
  const k = pct >= 1 ? 16 : pct > 0 ? Math.max(1, Math.min(15, Math.floor(pct * 16))) : 0;
  return `<svg class="rose" viewBox="0 0 64 64" role="img" aria-label="الإنجاز ${pctTxt(pct)}">${Array.from({ length: 16 }, (_, i) => `<path class="${i < k ? 'f' : ''}" transform="rotate(${i * 22.5} 32 32)" d="M32 3c3.600 5 4.600 8 4.600 11 0 4-2.300 6-4.600 9-2.300-3-4.600-5-4.600-9 0-3 1-6 4.600-11z"/>`).join('')}<polygon points="${star(8, 9.5, 7.3, 32)}"/></svg>`;
}
/* الصفحة الأولى: الشيخ في نجمة ثمانية وسط الزخرفة، ثم العلوم الستة */
function home() {
  const all = seriesStats({ videos: CAT.series.flatMap(s => s.videos) });
  const last = resumeTarget(), at = last && !last.next && S.p[last.v] ? S.p[last.v].t || 0 : 0;
  const recent = recentList(), nNew = recent.filter(isNew).length, st8 = R => star(8, R, R * .86, 134, Math.PI / 8);
  app.innerHTML = `
  <section class="hero"><svg class="medal" viewBox="0 0 268 268" role="img" aria-label="الشيخ صالح بن مصلح المرعشي"><defs><clipPath id="k8"><polygon points="${st8(118)}"/></clipPath><linearGradient id="q8" x2="0" y2="1"><stop stop-color="#2a4b86"/><stop offset="1" stop-color="#142a52"/></linearGradient></defs>
      <polygon points="${st8(132)}" fill="#142a52" stroke="#c5a869" stroke-width="2"/><polygon points="${st8(125)}" fill="none" stroke="#c5a869"/><polygon points="${st8(118)}" fill="url(#q8)" stroke="#c5a869" stroke-width="2"/><g clip-path="url(#k8)"><image href="assets/sheikh.webp" x="14" y="36" width="240" height="216.400"/></g></svg>
    <div class="nm"><small${S.name ? '' : ' class="wide"'}>${S.name ? `أهلًا بك يا ${esc(S.name)} في دروس الشيخ` : 'دروس فضيلة الشيخ'}</small><h1>صالح بن مصلح المرعشي</h1><p>${lessonsN(all.count)}، ${setsN(CAT.series.length)}، ${n(Math.round(all.total / 3600))} ساعة</p></div></section>
  ${last ? `<button class="cta resume" data-play="${last.v}" data-s="${last.s.id}"><span class="go">${PLAY}</span><span class="tx">
      <small>${last.next ? 'درسك التالي' : at > 5 ? `أكمل من ${fmtDur(at)}` : 'أكمل درسك'} في ${esc(last.s.title)}</small><b>${esc(CAT.videos[last.v].t)}</b></span></button>`
    : `<p class="cta resume lead"><span class="tx"><b>اختر علمًا وابدأ</b><small>تمتلئ وردة كل علم بالذهبي كلما أتممت من دروسه.</small></span></p>`}
  <ul class="fields">${liveCats().map(c => { const st = catStats(c.id), nw = inCat(c.id).flatMap(s => s.videos).filter(isNew).length;
    return `<li><a href="#/c/${c.id}">${rose(st.pct)}<span class="tx"><b>${esc(c.title).replace(/ (.*)/, '<span> $1</span>')}</b><small>${st.started ? `${n(st.done)} من ${n(st.count)}` : lessonsN(st.count)}</small>${nw ? `<em class="tag">${n(nw)} جديد</em>` : ''}</span></a></li>`; }).join('')}</ul>
  ${week()}
  ${recent.length ? `<h2 class="orn">أحدث الدروس</h2><p class="cnt"><a href="#/new">${nNew ? `${n(nNew)} جديد منذ زيارتك` : 'عرض الكل'}</a></p>
    <ol class="list box">${recent.slice(0, 4).map(v => row(v, SERIES_OF[v], true)).join('')}</ol>` : ''}
  <p class="src">يُراجع الموقع قناة الشيخ كل ست ساعات. آخر تحديث: ${updatedTxt()}.</p>`;
}
const jumps = () => app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => $('#g' + b.dataset.g).scrollIntoView({ behavior: 'instant' }));
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function week() {
  const l = (CAT.schedule || []).filter(x => BY_ID[x.s]);
  if (!l.length) return '';
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Riyadh' })).getDay();
  return `<h2 class="orn">دروس الأسبوع</h2><p class="cnt">مباشرة عبر زوم</p>
    <ul class="week">${l.map(x => `<li data-c="${BY_ID[x.s].cat}" class="${x.day === today ? 'on' : ''}"><a href="#/s/${x.s}"><span class="day">${DAYS[x.day]}</span><span class="tx"><b>${esc(BY_ID[x.s].title)}</b><small>${esc(x.time)}${x.day === today ? '، اليوم' : ''}</small></span>${GO}</a></li>`).join('')}</ul>`;
}

/* ---------------- صفحة العلم ---------------- */
const divs = s => {            // أقسام الكتاب الظاهرة: الأقسام الكبيرة إن وُجدت، وإلا فأبوابه
  const out = [];
  s.secs.forEach((x, k) => { const t = x.g || x.t, l = out[out.length - 1]; if (l && x.g && l.t === t) { l.v.push(...x.v); l.k.push(k); } else out.push({ t, v: [...x.v], k: [k] }); });
  return out;
};
function book(s) {
  const st = seriesStats(s), nw = s.videos.filter(isNew).length, d = divs(s), top = d.length > 7 ? 5 : 7;
  const sub = d.length > 1 ? d.slice(0, top).map((x, i) => `<a href="#/s/${s.id}/${i}">${esc(x.t)}</a>`).join('') + (d.length > top ? `<a href="#/s/${s.id}">و${n(d.length - top)} غيرها</a>` : '') : '';
  return `<article class="bk" data-c="${s.cat}"><a class="bk-a" href="#/s/${s.id}">${rose(st.pct)}<span class="tx">${nw ? `<em class="tag">${n(nw)} جديد</em>` : ''}<b>${esc(s.title)}</b>
    <small>${lessonsN(st.count)}، ${fmtHours(st.total)}${st.started ? `<span class="did">${st.pct >= 1 ? 'أتممته' : `أتممت ${n(st.done)}`}</span>` : ''}</small></span>${GO}</a>
    ${s.note ? `<p>${esc(s.note)}</p>` : ''}${sub ? `<div class="subs">${sub}</div>` : ''}</article>`;
}
function catPage(id) {
  const c = liveCats().find(x => x.id === id);
  if (!c) { app.innerHTML = `<div class="empty">لم أجد هذا القسم. <a href="#/">العودة إلى الرئيسية</a></div>`; return; }
  const st = catStats(id);
  app.innerHTML = `<section class="top" data-c="${id}"><a class="back" href="#/">${GO}الرئيسية</a>${rose(st.pct)}<div class="tx"><h1>${esc(c.title)}</h1>
      <p>${howMany(id)}، ${lessonsN(st.count)}، ${fmtHours(st.total)}</p>${st.started ? `<p>أتممت ${n(st.done)}، ${pctTxt(st.pct)}</p>` : ''}</div></section>
    <div class="books">${inCat(id).map(book).join('')}</div>
    <div class="head"><h2>علوم أخرى</h2></div><div class="more">${liveCats().filter(x => x.id !== id).map(x => `<a data-c="${x.id}" href="#/c/${x.id}">${esc(x.title)}</a>`).join('')}</div>`;
}

/* ---------------- صفحة الكتاب ---------------- */
let MARK = null;               // معرّف الكتاب الذي فُعّل فيه وضع التعليم
function tile(v, s) {
  const x = CAT.videos[v], f = frac(v), m = Math.round(dur(v) / 60);
  return `<button class="tl ${f >= 1 ? 'done' : ''} ${x.x ? 'wide' : ''}" data-l="${v}" data-play="${v}" data-s="${s.id}" aria-label="${esc(x.t)}${f >= 1 ? '، أتممته' : ''}">
    <b>${x.n}</b>${x.x ? `<span>${esc(x.x)}</span>` : ''}<small>${isNew(v) ? 'جديد' : f > 0 && f < 1 ? `بقي ${n(Math.max(1, Math.round(m * (1 - f))))} د` : m ? `${n(m)} د` : ''}</small>${f >= 1 ? OK : ''}<i class="p" style="width:${f < 1 ? f * 100 : 0}%"></i></button>`;
}
function chapter(s, x, k) {
  const q = seriesStats({ videos: x.v }), caps = x.v.filter(v => CAT.videos[v].x).length, rows = caps > x.v.length / 2;
  const long = x.v.some(v => CAT.videos[v].n.length > 3);
  return `<section class="chap ${q.pct >= 1 ? 'full' : ''}" id="k${k}"><header><h3>${esc((x.t || s.title).replace(/^الجامع: /, ''))}</h3><small>${q.pct >= 1 ? 'أتممته' : q.started ? `${n(q.done)} من ${n(q.count)}` : lessonsN(q.count)}</small>
      <button class="tick" data-complete="${s.id}" data-k="${k}" aria-pressed="${q.pct >= 1}" aria-label="${q.pct >= 1 ? 'إلغاء إتمام' : 'أتممت كل دروس'} ${esc(x.t || s.title)}"><span>${OK}</span></button></header>
    ${rows ? `<ol class="list">${x.v.map(v => row(v, s)).join('')}</ol>` : `<div class="tiles ${long ? 'long' : ''}">${x.v.map(v => tile(v, s)).join('')}</div>`}</section>`;
}
function seriesPage(id) {
  const s = BY_ID[id];
  if (!s) { app.innerHTML = `<div class="empty">لم أجد هذه السلسلة. <a href="#/">العودة إلى الرئيسية</a></div>`; return; }
  const st = seriesStats(s), here = S.last && S.last.s === id && frac(S.last.v) < 1 ? S.last.v : null;
  const nextV = here || s.videos.find(v => frac(v) < 1) || s.videos[0], d = divs(s), big = s.secs.some(x => x.g);
  const srcs = [...new Set(s.videos.map(v => CAT.videos[v].c).filter(Boolean))], tiles = s.secs.some(x => x.v.filter(v => CAT.videos[v].x).length <= x.v.length / 2);
  if (MARK !== id) MARK = null;
  app.innerHTML = `<section class="top" data-c="${s.cat}"><a class="back" href="#/c/${s.cat}">${GO}${esc(catTitle(s.cat))}</a><div class="tx"><h1>${esc(s.title)}</h1>
      <p>${lessonsN(st.count)}، ${fmtHours(st.total)}${st.started ? `، أتممت ${n(st.done)}` : ''}</p>${st.started ? meter(st.pct) : ''}</div>
    <button class="cta" data-play="${nextV}" data-s="${s.id}"><span class="go">${PLAY}</span><span class="tx"><small>${st.pct >= 1 ? 'أعد من البداية' : st.started ? 'أكمل من هنا' : 'ابدأ بأول درس'}</small><b>${esc(CAT.videos[nextV].t)}</b></span></button></section>
  <div class="bookpage" data-c="${s.cat}">
  ${d.length > 1 ? `<nav class="jump" aria-label="أقسام الكتاب">${d.map((x, i) => { const q = seriesStats({ videos: x.v }); return `<button data-g="${i}" class="${q.pct >= 1 ? 'full' : ''}">${esc(x.t.replace(/^(الجامع: |سورة )/, ''))}</button>`; }).join('')}</nav>` : ''}
  <div class="markbar">${tiles ? `<button class="sw" id="markBtn" aria-pressed="${MARK === id}"><i></i>علّم ما سمعته سابقًا</button>` : ''}<button class="link" data-complete="${s.id}">${st.pct >= 1 ? 'إلغاء إتمام الكتاب' : 'أتممته كله'}</button></div>
  <p class="hint" ${MARK === id ? '' : 'hidden'}>المس الدروس التي سمعتها لتعليمها، ثم أغلق هذا الخيار لتعود إلى التشغيل.</p>
  ${d.map((x, i) => `<section class="grp" id="g${i}">${big ? `<h2 class="orn">${esc(x.t)}</h2><p class="cnt">${lessonsN(x.v.length)}</p>` : ''}<div class="chaps ${s.secs.length === 1 ? 'one' : ''}">${x.k.map(k => chapter(s, s.secs[k], k)).join('')}</div></section>`).join('')}
  <p class="src">${s.note ? esc(s.note) + '.<br>' : ''}المصدر: ${s.official ? `<a href="https://www.youtube.com/channel/${CAT.channel}" target="_blank" rel="noopener">قناة درر دروس الشيخ صالح المرعشي</a>` : ''}${s.official && srcs.length ? '، ' : ''}${srcs.map(esc).join('، ')}</p></div>`;
  app.classList.toggle('marking', MARK === id);
  const mb = $('#markBtn');
  if (mb) mb.onclick = () => { MARK = MARK ? null : id; mb.setAttribute('aria-pressed', !!MARK); $('.hint').hidden = !MARK; app.classList.toggle('marking', !!MARK); };
  jumps(); markPlaying(); spy();
}
/* يبرز القسم الذي أمامك في شريط الأقسام */
function spy() {
  const nav = $('.jump'); if (!nav) return;
  let on = 0; app.querySelectorAll('.grp').forEach((g, i) => { if (g.getBoundingClientRect().top < nav.getBoundingClientRect().bottom + 40) on = i; });
  const b = nav.children[on]; if (b.classList.contains('on')) return;
  [...nav.children].forEach(x => x.classList.toggle('on', x === b));
  const r = b.getBoundingClientRect(), w = nav.getBoundingClientRect();
  nav.scrollBy({ left: r.left + r.width / 2 - w.left - w.width / 2, behavior: 'instant' });
}
let spyT = 0;
window.addEventListener('scroll', () => { if (!spyT) spyT = requestAnimationFrame(() => { spyT = 0; spy(); }); }, { passive: true });

function ytUrl(v, t) {
  if (t == null) { const p = S.p[v]; t = p && !p.done && p.t > 5 ? p.t - 3 : 0; }
  return `https://www.youtube.com/watch?v=${encodeURIComponent(v)}${t > 5 ? '&t=' + Math.floor(t) + 's' : ''}`;
}
/* صف درس بعنوانه. full: خارج صفحة كتابه، فيُذكر عنوانه الكامل وكتابه */
function row(v, s, full) {
  const x = CAT.videos[v], f = frac(v), p = S.p[v], sub = [];
  if (isNew(v)) sub.push('<span class="new">جديد</span>');
  if (full) sub.push(esc(s.title));
  if (dur(v)) sub.push(fmtDur(dur(v)));
  if (p && !p.done && p.t > 5) sub.push(`توقّفت عند ${fmtDur(p.t)}`);
  return `<li class="ls ${f >= 1 ? 'done' : ''}" data-c="${s.cat}" data-l="${v}" data-play="${v}" data-s="${s.id}"><span class="no">${full ? PLAY : x.n}</span>
    <button class="t"><b>${esc(full ? x.t : x.x || x.t)}</b><small>${sub.join('، ')}</small></button>
    <button class="tick" data-tick="${v}" aria-pressed="${f >= 1}" aria-label="أتممت هذا الدرس"><span>${OK}</span></button><i class="p" style="width:${f < 1 ? f * 100 : 0}%"></i></li>`;
}

/* ---------------- الجديد والبحث والإنجاز ---------------- */
function recentList() {
  const l = (CAT.latest || []).filter(v => SERIES_OF[v]), seen = new Set(l);
  return l.concat(Object.keys(CAT.videos).filter(v => !seen.has(v) && isNew(v) && SERIES_OF[v]).sort((a, b) => S.seen[b] - S.seen[a]));
}
function newPage() {
  app.innerHTML = `<div class="head first"><h1>أحدث الدروس</h1><p>آخر تحديث: ${updatedTxt()}</p></div>
    <ol class="list box">${recentList().map(v => row(v, SERIES_OF[v], true)).join('')}</ol>`;
  markPlaying();
}
function updateNewBadge() {
  const b = $('#newCount'), k = recentList().filter(isNew).length;
  b.textContent = n(k); b.hidden = !k;
}
const LAT = t => t.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function searchPage(q) {
  const words = LAT(normAr(q.trim())).split(/\s+/).filter(Boolean);
  if (!words.length) {
    app.innerHTML = `<p class="muted">اكتب اسم كتاب أو باب أو سورة، أو جرّب:</p><div class="more">${['كتاب النكاح', 'سورة النساء', 'صفة الصلاة', 'الحج', 'الأدب', 'ابن عثيمين'].map(x => `<a href="#/q/${encodeURIComponent(x)}">${x}</a>`).join('')}</div>`;
    return;
  }
  const hit = t => { const x = LAT(normAr(t)); return words.every(w => x.includes(w)); };
  const ss = CAT.series.filter(s => hit(s.title)), ch = [], ls = [];
  for (const s of CAT.series) {
    s.secs.forEach((x, k) => { if (x.t && hit(x.t)) ch.push([s, x, k]); });
    for (const v of s.videos) if (hit(CAT.videos[v].t) || (!ss.includes(s) && hit(s.title + ' ' + CAT.videos[v].t))) ls.push(v);
  }
  app.innerHTML = `${ss.length ? `<div class="books">${ss.map(book).join('')}</div>` : ''}
    ${ch.length ? `<div class="head"><h2>أبواب</h2></div><ul class="week">${ch.slice(0, 20).map(([s, x, k]) => `<li data-c="${s.cat}"><a href="#/s/${s.id}/k${k}"><span class="tx"><b>${esc(x.t)}</b><small>${esc(s.title)}، ${lessonsN(x.v.length)}</small></span>${GO}</a></li>`).join('')}</ul>` : ''}
    ${ls.length ? `<div class="head"><h2>دروس</h2><p>${lessonsN(ls.length)}</p></div><ol class="list box">${ls.slice(0, 200).map(v => row(v, SERIES_OF[v], true)).join('')}</ol>` : ''}
    ${!ss.length && !ch.length && !ls.length ? '<div class="empty">لا نتائج. جرّب كلمة أخرى، مثل اسم الكتاب أو السورة.</div>' : ''}`;
  markPlaying();
}
let qT = 0;
$('#q').addEventListener('input', e => {
  clearTimeout(qT); const v = e.target.value;
  qT = setTimeout(() => { history.replaceState(null, '', '#/q/' + encodeURIComponent(v)); route(); }, 250);
});
$('#qForm').addEventListener('submit', e => { e.preventDefault(); $('#q').blur(); });
function mePage() {
  const all = seriesStats({ videos: CAT.series.flatMap(s => s.videos) });
  const active = CAT.series.filter(s => { const p = seriesStats(s); return p.started && p.pct < 1; });
  const seen = s => s.videos.reduce((m, v) => Math.max(m, (S.p[v] && S.p[v].at) || 0), 0);
  app.innerHTML = `<div class="head first"><h1>إنجازي</h1></div>
  <section class="board">${dial(all.count ? all.done / all.count : 0, 'من كل الدروس')}
    <p>${all.watched > 30 ? `أتممت ${all.done === 1 ? 'درسًا واحدًا' : all.done === 2 ? 'درسين' : lessonsN(all.done)}، واستمعت إلى ${fmtHours(all.watched)}.` : 'لم تبدأ بعد. شغّل أي درس وسيُسجَّل تقدّمك هنا تلقائيًا.'}</p>
    <ul class="cats">${liveCats().map(c => { const x = catStats(c.id); return `<li data-c="${c.id}"><a href="#/c/${c.id}"><span><b>${esc(c.title)}</b><small>${n(x.done)} من ${n(x.count)}</small></span>${meter(x.pct)}</a></li>`; }).join('')}</ul></section>
  ${active.length ? `<div class="head"><h2>ما بدأته</h2></div><div class="books">${active.sort((a, b) => seen(b) - seen(a)).map(book).join('')}</div>` : ''}`;
}

/* ---------------- التوجيه ---------------- */
function route() {
  if (!CAT) return;
  let h = location.hash.slice(1); try { h = decodeURIComponent(h); } catch (e) {}
  const m = h.match(/^\/(c|s)\/([\w-]+)(?:\/(k?)(\d+))?$/), q = h.match(/^\/q(?:\/(.*))?$/), page = q ? 'q' : h === '/new' ? 'new' : h === '/me' ? 'me' : 'home';
  if (!m || m[1] !== 's') { MARK = null; app.classList.remove('marking'); }
  $('#searchBar').hidden = page !== 'q'; $('#mePanel').hidden = page !== 'me';
  if (m) m[1] === 'c' ? catPage(m[2]) : seriesPage(m[2]);
  else if (q) { const t = q[1] || ''; if ($('#q').value.trim() !== t.trim()) $('#q').value = t; searchPage(t); }
  else ({ new: newPage, me: mePage, home })[page]();
  document.querySelectorAll('.tabs [data-tab]').forEach(a => a.dataset.tab === page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  updateNewBadge();
  const to = m && m[4] && document.getElementById((m[3] || 'g') + m[4]);
  to ? to.scrollIntoView({ behavior: 'instant' }) : window.scrollTo({ top: 0, behavior: 'instant' });
}
window.addEventListener('hashchange', route);
// في آيفون لا تظهر لوحة المفاتيح إلا إن كان التركيز داخل اللمسة نفسها
$('[data-tab=q]').addEventListener('click', () => { $('#searchBar').hidden = false; $('#q').focus(); });
/* ---------------- النقرات ---------------- */
app.addEventListener('click', e => {
  const comp = e.target.closest('[data-complete]');
  if (comp) {
    e.preventDefault(); e.stopPropagation();
    const s = BY_ID[comp.dataset.complete]; if (!s) return;
    const sec = comp.dataset.k ? s.secs[+comp.dataset.k] : null, vids = sec ? sec.v : s.videos, name = (sec && sec.t) || s.title;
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
  const tick = e.target.closest('[data-tick]');
  if (tick) {
    e.preventDefault(); e.stopPropagation();
    const v = tick.dataset.tick, p = S.p[v] || (S.p[v] = { t: 0 });
    p.done = !p.done; if (!p.done) p.t = 0; p.at = Date.now(); save();
    refresh(); toast(p.done ? 'أُضيف الدرس إلى ما أتممته' : 'أُلغي تعليم الدرس');
    return;
  }
  const pl = e.target.closest('[data-play]');
  if (pl && MARK && pl.classList.contains('tl')) {
    const v = pl.dataset.play, p = S.p[v] || (S.p[v] = { t: 0 });
    p.done = !p.done; if (!p.done) p.t = 0; p.at = Date.now(); save(); refresh();
    return;
  }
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
  const dock = $('#playerDock'); if (dock.hidden) dock.classList.remove('min'); dock.hidden = false; document.body.classList.add('playing-on');
  $('#pTitle').textContent = CAT.videos[v]?.t || '';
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
  document.querySelectorAll(`[data-l="${cur.v}"] .p`).forEach(i => i.style.width = frac(cur.v) * 100 + '%');
}
function refreshSoft() { updateDoneBtn(); refresh(); }
function markPlaying() {
  document.querySelectorAll('.playing').forEach(x => x.classList.remove('playing'));
  if (cur) document.querySelectorAll(`[data-l="${cur.v}"]`).forEach(x => x.classList.add('playing'));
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
$('#pClose').onclick = () => { track(true); save(true); try { YTP && YTP.pauseVideo(); } catch (e) {} $('#playerDock').hidden = true; document.body.classList.remove('playing-on'); clearInterval(tick); };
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
    save(true); refresh(); toast(`استُورد التقدّم (${n(c)} درسًا)`);
  } catch (err) { toast('تعذّرت قراءة الملف'); }
  e.target.value = '';
};
$('#resetBtn').onclick = () => {
  if (!confirm('سيُمسح كل تقدّمك في هذا المتصفّح. هل أنت متأكد؟')) return;
  const now = Date.now();
  for (const v in S.p) S.p[v] = { t: 0, done: false, at: now };
  S.last = null; S.lastAt = now; save(true); refresh();
};
/* ---------------- التشغيل ---------------- */
const APP_V = '6';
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
