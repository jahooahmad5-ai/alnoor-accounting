'use strict';
// دفتر — التنقّل بين الصفحات: الموجّه (route)، زر الرجوع، حماية الفاتورة المفتوحة، وهيكل الواجهة (القائمة والشريط العلوي والسفلي)
// كل شاشة بتسجّل حالها بـ V (مثلاً V.home بـ app/home.js)، والإقلاع (app/boot.js) بيفتح أول صفحة
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

/* ------------------------- الموجّه ------------------------- */
const V = {};
const NAV_MAP = { voucher: 'vouchers', invoice: 'invoices', entry: 'journal', report: 'reports' };
let keepScrollY = null;
// أول صفحة بعد ما فتح البرنامج (أو رجع حمّل لحالو بنص الشغل)
let booted = false;
// الفاتورة المفتوحة: ما منطلع منها إلا إذا انحفظت أو انحذفت
let leaveGuard = null, curHash = location.hash;
window.addEventListener('beforeunload', e => { if (leaveGuard && leaveGuard.dirty()) { e.preventDefault(); e.returnValue = ''; } });
/* زر الرجوع بالموبايل: من أي صفحة بيرجع للرئيسية، ومن الرئيسية بيطلع من البرنامج.
   السجل دايماً: [الرئيسية، الصفحة الحالية] — التنقل بين الصفحات بيستبدل الصفحة الحالية بدل ما يكدّسها */
const isHomeHash = h => {
  const name = String(h || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return !V[name] || name === 'home' || (name === 'pos' && posDevice());
};
let homeBelow = false;
function go(h) {
  // فاتورة لسا ما انحفظت: منسأل قبل ما نطلع (بلا ما نلمس السجل)
  if (leaveGuard && h !== location.hash && leaveGuard.dirty()) return leaveGuard.ask(h);
  if (location.hash === h || (!location.hash && isHomeHash(h) && isHomeHash(location.hash))) return route();
  const fromHome = isHomeHash(location.hash), toHome = isHomeHash(h);
  if (toHome && !fromHome && homeBelow) return history.back(); // الرئيسية تحت ← منرجعلها بدل ما نزيد صفحة
  if (fromHome && !toHome) { homeBelow = true; location.hash = h; return; }
  location.replace(h.startsWith('#') ? h : '#' + h);
}
// أول ما يفتح البرنامج على صفحة غير الرئيسية: منحط الرئيسية تحتها (مرة وحدة بكل جلسة — مش بعد كل إعادة تحميل)
function histInit() {
  let done = false; try { done = sessionStorage.getItem('daftar_hist') === '1'; sessionStorage.setItem('daftar_hist', '1'); } catch (e) { /* */ }
  if (isHomeHash(location.hash)) { homeBelow = false; return; }
  homeBelow = true;
  if (done) return;
  const cur = location.hash; history.replaceState(null, '', '#/'); history.pushState(null, '', cur);
}
// روابط الصفحات (<a href="#/…">) بتمشي بنفس القاعدة
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
  e.preventDefault(); go(a.getAttribute('href'));
});
// رجعنا للرئيسية بزر الرجوع ← ما عاد في شي تحتها
window.addEventListener('popstate', () => { if (isHomeHash(location.hash)) homeBelow = false; });
/* ---- هيكل الواجهة: قسم القائمة الحالي، عنوان الشريط العلوي، والشريط السفلي بالموبايل ---- */
const SEC_OF = { home: 'home', sales: 'sales', purchases: 'purchases', invoices: 'invoices', stock: 'stock', car: 'stock', carcount: 'stock', transfer: 'stock', items: 'items', groups: 'items',
  parties: 'parties', debts: 'parties', cash: 'cash', vouchers: 'cash', voucher: 'cash', accounts: 'cash', journal: 'cash', entry: 'cash',
  reports: 'reports', report: 'reports', returns: 'returns', settings: 'settings', admin: 'settings', outbox: 'sales', rejects: 'sales' };
const REP_SEC = { stock: 'stock', itemcard: 'stock', soldby: 'sales', autobuy: 'purchases', parties: 'parties' };
function navSection(key, id, q) {
  const tSec = t => (t === 'purchase' ? 'purchases' : t === 'saleReturn' || t === 'purchaseReturn' ? 'returns' : 'sales');
  if (key === 'invoice') return tSec(id === 'new' ? (q.type || 'sale') : (db.invoices.find(x => x.id === id) || {}).type);
  if (key === 'invoices') return q.t === 'purchase' ? 'purchases' : q.t === 'saleReturn' || q.t === 'purchaseReturn' ? 'returns' : 'invoices';
  if (key === 'voucher' && q.mode === 'cust') return 'sales';
  if (key === 'report') return REP_SEC[id] || 'reports';
  return SEC_OF[key] || '';
}
const BN_OFF = ['invoice', 'voucher', 'pos', 'lock', 'sellersetup'];
let topDate = '';
function shellState(key, sec, nav) {
  const b = document.body; b.dataset.route = key;
  b.classList.toggle('bn', !BN_OFF.includes(key));
  const hh = location.hash || '#/';
  $$('#nav .nav-sec').forEach(s => { const on = s.dataset.sec === sec; s.classList.toggle('cur', on); if (on) s.classList.add('open'); else if (s.dataset.auto !== '0') s.classList.remove('open'); });
  $$('#nav .nav-sub a').forEach(a => a.classList.toggle('cur', a.getAttribute('href') === hh));
  const bk = key === 'home' ? 'home' : (key === 'invoices' || (key === 'invoice' && sec !== 'sales')) ? 'invoices' : (key === 'items' || key === 'groups') ? 'items' : '';
  $$('#bnav [data-b]').forEach(a => a.classList.toggle('on', a.dataset.b === bk));
  // عنوان القسم بالشريط العلوي (الكمبيوتر) مع تاريخ اليوم
  const ts = document.getElementById('topSec'); if (!ts) return;
  const main = sec && $(`#nav .nav-sec[data-sec="${sec}"] > a span`), home = $('#nav a[data-r=home] span');
  const label = (key === 'home' ? home && home.textContent : main ? main.textContent : '') || APP_NAME;
  if (!topDate) { try { topDate = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); } catch (e) { topDate = today(); } }
  ts.innerHTML = `${esc(label)}<small>${esc(topDate)}</small>`;
}
// فتح/سكّر أقسام القائمة، «القائمة» من الشريط السفلي، واختصار F2 (فاتورة مبيع جديدة)
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('.nav-tog');
  if (t) { e.preventDefault(); const s = t.closest('.nav-sec'); s.classList.toggle('open'); s.dataset.auto = s.classList.contains('open') ? '0' : ''; return; }
  if (e.target.closest && e.target.closest('#bnavMore')) document.body.classList.add('menu-open');
});
document.addEventListener('keydown', e => {
  if (e.key !== 'F2' || e.ctrlKey || e.altKey || e.metaKey) return;
  const b = document.body; if (b.classList.contains('locked') || isCollector() || (posDevice() && !isSeller())) return;
  if ($('#dlg') && $('#dlg').open) return;
  e.preventDefault(); go('#/invoice/new?type=sale');
});
// الكيبورد مفتوح (خانة كتابة): منخبّي الشريط السفلي حتى ما يغطّي الخانات
const KB_IN = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),textarea';
document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches(KB_IN)) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!(a && a.matches && a.matches(KB_IN))) document.body.classList.remove('kb'); }, 60));

function route() {
  { const r = fixOrphans(); if (r) setTimeout(() => toast([r.made ? `👤 وصلت فواتير/سندات على ${r.made} حساب غير موجود هنا — أُنشئ له «حساب غير معروف» حتى لا يضيع الدين. عدّل اسمه من قائمة الزبائن` : '', r.back ? `👤 ${r.back} زبون محذوف عاد للظهور لأن عليه حركات من جهاز آخر` : ''].filter(Boolean).join('\n'), !!r.made), 600); }
  if (leaveGuard && location.hash !== curHash && leaveGuard.dirty()) {
    const target = location.hash; history.pushState(null, '', curHash); leaveGuard.ask(target); return;
  }
  leaveGuard = null; curHash = location.hash;
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const [name, id] = path.split('/');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const view = $('#view');
  view.onclick = view.oninput = view.onchange = view.onsubmit = null;
  view.classList.remove('typing'); document.body.classList.toggle('sheet-open', false);
  { const tc = $('#topCnt'); if (tc) tc.hidden = true; }
  let key = V[name] ? name : 'home';
  // لسا السحابة ما تحمّلت: ما منفرجي شي لحتى نعرف إذا الموبايل مسموحله (ما في وميض للدفتر)
  if (!window.Cloud && window.DAFTAR_CLOUD && window.DAFTAR_CLOUD.url) { view.innerHTML = '<p class="muted" style="text-align:center;margin-top:40px">⏳</p>'; return; }
  if (isSeller()) {
    const bad = !(isCollector() ? COLLECTOR_ROUTES : SELLER_ROUTES).includes(key)
      || (key === 'invoice' && (id === 'new' ? (q.type || 'sale') !== 'sale' : (() => { const iv = db.invoices.find(x => x.id === id); return !iv || iv.type !== 'sale' || iv.rep !== myRep(); })()));
    if (bad) { if (location.hash && location.hash !== '#/') { toast('🔒 هذه الصفحة مغلقة في وضع البائع', 1); } history.replaceState(null, '', '#/'); key = 'home'; }
  } else if (needLogin() && key !== 'pos' && key !== 'sellersetup') {
    key = 'lock';
  } else if (posDevice() && key !== 'pos' && key !== 'sellersetup') {
    // موبايل نقطة بيع لسا ما سجّل دخول المندوب: ما بيشوف دفتر أبداً، بس صفحة التجهيز
    history.replaceState(null, '', '#/pos'); key = 'pos';
  }
  const nav = NAV_MAP[key] || key;
  const sec = navSection(key, id, q);
  $$('#nav a').forEach(a => { const s = a.closest('.nav-sec'); a.classList.toggle('on', a.dataset.r === nav && (!s || !sec || s.dataset.sec === sec)); });
  shellState(key, sec, nav);
  document.body.classList.remove('menu-open');
  V[key](id, q, view); booted = true; subBar();
  // بعد «حفظ» منضل بنفس المكان بالصفحة؛ غير هيك منطلع لفوق
  if (keepScrollY != null) { const y = keepScrollY; keepScrollY = null; window.scrollTo(0, y); requestAnimationFrame(() => window.scrollTo(0, y)); }
  else window.scrollTo(0, 0);
}
