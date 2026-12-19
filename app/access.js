'use strict';
// دفتر — مين عم يستعمل هالموبايل وشو مسموحله: المدير، المندوب (نقطة البيع)، محصّل الديون، الموبايل المقفول،
// صناديق المندوبين، وانتهاء الاشتراك (للقراءة بس)
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

/* ------------------------- وضع البيّاع (لهالموبايل بس) ------------------------- */
// محفوظ عالجهاز (مش بالمزامنة) — هيك بيتفعّل على موبايل الشب بس
// «وضع البيّاع» القديم (بالرمز السري) انشال: الموبايل يلي كان عليه بيصير موبايل نقطة بيع (بالباركود والتفعيل)
try {
  const old = JSON.parse(localStorage.getItem('daftar_seller') || 'null');
  if (old) {
    const cs = JSON.parse(localStorage.getItem('daftar-cloud-v1') || '{}');
    if (!(cs.session && cs.company && cs.owner)) { // موبايل المدير ما منقفله
      localStorage.setItem('daftar_pos_device', '1');
      if (old.name && !localStorage.getItem('daftar_rep_name')) localStorage.setItem('daftar_rep_name', old.name);
    }
    localStorage.removeItem('daftar_seller');
  }
} catch (e) { /* */ }
// وضع البيّاع: إما متفعّل يدوي عالموبايل، أو تلقائي لأي حساب عضو بالشركة مش صاحبها (المندوب)
const autoSeller = () => !!(window.Cloud && Cloud.info && Cloud.info().member);
const isSeller = () => autoSeller();
// محصّل الديون: مندوب ما بيوصله إلا زباين محدّدين (من السيرفر)، وشغلته سندات قبض بس
const isCollector = () => isSeller() && !!(window.Cloud && Cloud.info().collector);
const REP_KEY = 'daftar_rep_name';
const repName = () => { try { return localStorage.getItem(REP_KEY) || ''; } catch (e) { return ''; } };
const myRep = () => (isSeller() && (repName() || (window.Cloud && Cloud.info().email) || 'مندوب')) || '';
const repTag = i => (i && i.rep ? ` — مندوب: ${i.rep}` : '');
const repTagH = i => esc(repTag(i)); // للـ HTML (اسم المندوب جاي من موبايل تاني — ما منثق فيه)
// صندوق خاص لكل مندوب (بينعمل عند المدير لما يفعّل موبايله، وبيوصل للمندوب بالمزامنة)
const myBox = () => { const n = myRep(); return n ? db.accounts.find(a => a.repBox === n) : null; };
function ensureRepBox(name) {
  name = String(name || '').trim(); const p = acc('cashGroup');
  if (!name || !p || isSeller() || db.accounts.some(a => a.repBox === name)) return false;
  db.accounts.push({ id: 'repbox_' + uid(), code: nextCode(p), name: 'صندوق المندوب: ' + name, type: p.type, parent: 'cashGroup', group: false, repBox: name });
  save(); return true;
}
// أي مندوب إله فواتير أو سندات: منعمله صندوق (للمندوبين يلي انضافوا قبل ميزة الصندوق)
function ensureAllRepBoxes() {
  if (isSeller() || !acc('cashGroup')) return;
  [...new Set([...db.invoices, ...db.vouchers].map(x => x.rep).filter(Boolean))].forEach(n => ensureRepBox(n));
}
const NO_BOX = '💰 لم يصل صندوقك بعد — اضغط 🔄 مزامنة. إذا استمرت المشكلة، اطلب من المدير فتح الإعدادات لديه';
const SELLER_ROUTES = ['home', 'invoices', 'invoice', 'vouchers', 'car'];
const COLLECTOR_ROUTES = ['home', 'vouchers'];
// المندوب ما بيضيف زباين جداد: الزبون الجديد ما بينرفع للمدير (بيعمل خربطة بالحسابات) — المدير بيضيفه
const NO_NEW_PARTY = '🔒 لا يمكن إضافة زبون جديد من جهاز المندوب — اطلب من المدير إضافته وسيظهر لديك تلقائياً';
// موبايل انفتح من رابط/باركود نقطة البيع: بينقفل عليها من أول فتحة (حتى قبل تسجيل الدخول)
const POS_DEV_KEY = 'daftar_pos_device';
// قفل البرنامج: الدفتر الكامل بيفتح بس على موبايل مسجّل دخول بحساب المدير وفاتح الشركة — غير هيك شاشة دخول بس
const needLogin = () => { if (!window.Cloud || isSeller() || posDevice()) return false; const i = Cloud.info(); return !!i.configured && !i.owner; };
const posDevice = () => { try { return localStorage.getItem(POS_DEV_KEY) === '1'; } catch (e) { return false; } };
function applySellerUI() {
  const on = isSeller();
  document.body.classList.toggle('seller', on || posDevice());
  document.body.classList.toggle('locked', needLogin());
  // موبايل المندوب: بيبيّن «نقطة البيع» بس، بلا اسم دفتر ولا قائمة
  const tt = document.getElementById('topTitle');
  if (on && isCollector()) { if (tt) tt.textContent = '💰 تحصيل الديون'; document.title = 'تحصيل الديون' + (myRep() ? ' — ' + myRep() : ''); }
  else if (on || posDevice()) { if (tt) tt.textContent = '🧑‍💼 نقطة البيع'; document.title = 'نقطة البيع' + (myRep() ? ' — ' + myRep() : ''); }
  else { if (tt) tt.textContent = APP_NAME; document.title = APP_NAME; }
  const b = document.getElementById('sellerExit'); if (b) b.remove();
}

/* ---- الاشتراك: تجربة شهر، وبعدها للقراءة بس ---- */
const readOnly = () => !!(window.Cloud && Cloud.info().expired);
const SUB_CONTACT = 'تواصل مع صاحب البرنامج لتجديد الاشتراك';
// شريط فوق كل الصفحات: «خلص» أو «باقي كم يوم» (آخر 7 أيام)
function subBar() {
  const main = document.getElementById('view'); if (!main) return;
  let b = document.getElementById('subBar');
  const i = window.Cloud ? Cloud.info() : {}, end = i.paidUntil ? Date.parse(i.paidUntil) : 0;
  const left = end ? Math.ceil((end - Date.now()) / 864e5) : 99;
  const html = i.expired ? `⛔ <b>انتهى الاشتراك</b> — أصبح البرنامج للقراءة فقط (يمكنك العرض والطباعة، لكن لا يُحفظ أي شيء جديد). بياناتك كلها محفوظة. ${SUB_CONTACT}.`
    : left <= 7 ? `⏳ بقي <b>${left} ${left === 1 ? 'يوم' : 'أيام'}</b> على نهاية الاشتراك (${isoLocal(new Date(end))}) — ${SUB_CONTACT}.` : '';
  if (!html) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'subBar'; main.parentNode.insertBefore(b, main); }
  b.className = 'sub-bar' + (i.expired ? ' sub-end' : '');
  if (b.innerHTML !== html) b.innerHTML = html;
}
// حاول يحفظ والاشتراك خالص: منقلّه، ومنرجّع البرنامج لآخر شي محفوظ (التعديل ما انحفظ)
function expiredStop() {
  if (document.getElementById('subStop')) return;
  const o = document.createElement('div'); o.id = 'subStop'; o.className = 'sub-stop';
  o.innerHTML = `<div class="card"><p style="font-size:44px;margin:0">⛔</p><h3>انتهى الاشتراك</h3>
    <p>أصبح البرنامج <b>للقراءة فقط</b>، لذلك <b>لم يُحفظ</b> هذا التعديل.<br>بياناتك كلها محفوظة ولن تُحذف — ${SUB_CONTACT}.</p>
    <button type="button" class="btn pri" id="subOk">حسناً</button></div>`;
  document.body.appendChild(o);
  setTimeout(() => { const d = document.getElementById('dlg'); if (d && d.open) d.close(); }, 0);
  o.querySelector('#subOk').onclick = () => { leaveGuard = null; location.reload(); };
}
