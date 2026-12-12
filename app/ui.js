'use strict';
// دفتر — أدوات الواجهة، الموجّه (التنقّل بين الصفحات)، وضع البيّاع، باركود نقطة البيع، والبحث بقائمة الزباين
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- واجهة: أدوات ------------------------- */
function field(f, v) {
  v = v ?? '';
  const req = f.req ? 'required' : '';
  let inp;
  if (f.t === 'select') inp = `<select name="${f.k}" ${req}>${f.opts.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  else if (f.t === 'textarea') inp = `<textarea name="${f.k}" rows="2">${esc(v)}</textarea>`;
  else inp = `<input name="${f.k}" type="${f.t || 'text'}" value="${esc(v)}" ${f.t === 'number' ? 'step="any" inputmode="decimal"' : ''} ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${req}>`;
  return `<label class="fld ${f.full ? 'full' : ''}"><span>${esc(f.l)}</span>${inp}</label>`;
}
const fields = (arr, vals = {}) => `<div class="grid2">${arr.map(f => field(f, vals[f.k])).join('')}</div>`;
const optsHtml = (opts, v) => opts.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`).join('');
const head = (title, actions = '') => `<div class="ph"><h1>${title}</h1><div class="acts">${actions}</div></div>`;
const kpi = (l, v, c = '') => `<div class="kpi ${c}"><span>${l}</span><b>${v}</b></div>`;
// أيقونة من مجموعة أيقونات البرنامج (index.html) — ico('cart')
const ico = (n, c = '') => `<svg class="ic${c ? ' ' + c : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const table = (heads, rows, foot = '', cls = '') => `<div class="tbl"><table class="${cls}"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${heads.length}" class="empty">لا توجد بيانات</td></tr>`}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>`;

function modal(title, body, { onSave, saveText = 'حفظ', closeText = 'إغلاق', extra = '' } = {}) {
  const d = $('#dlg');
  d.innerHTML = `<form class="dlg-form" novalidate><header><h3>${esc(title)}</h3><button type="button" class="x" data-close>✕</button></header>
    <div class="dlg-body">${body}</div>
    <footer>${onSave ? `<button class="btn pri">${saveText}</button>` : ''}${extra}<button type="button" class="btn" data-close>${closeText}</button></footer></form>`;
  const f = $('form', d);
  f.onsubmit = e => {
    e.preventDefault();
    if (!f.checkValidity()) { f.reportValidity(); return; }
    if (!onSave || window.__savingDocument || f.dataset.saving) return;
    const finish = ok => { if (ok !== false && d.open && f.isConnected) d.close(); };
    const result = onSave(Object.fromEntries(new FormData(f)), f);
    if (result && typeof result.then === 'function') {
      f.dataset.saving = '1';
      const submit = $('button:not([type]),button[type=submit]', f);
      if (submit) submit.disabled = true;
      Promise.resolve(result).then(finish, err => toast('تعذّر حفظ العملية: ' + (err && err.message || err), 1))
        .finally(() => { delete f.dataset.saving; if (submit) submit.disabled = false; });
    } else finish(result);
  };
  $$('[data-close]', d).forEach(b => (b.onclick = () => d.close()));
  d.showModal();
  fitDlg();
  return f;
}
/* ---- النوافذ والكيبورد ----
   الموبايل: الكيبورد بيصغّر المساحة الظاهرة (visualViewport) بس الصفحة بتضل بطولها، فالنافذة المتوسّطة بنص الصفحة كان
   ينزل جزء منها تحت الكيبورد وبيضيع آخر القائمة. هون منحسب المساحة الظاهرة فوق الكيبورد (--kb-t/--kb-h) ومنحط
   data-kb ← الـCSS بيطلّع النافذة لأول المساحة وبيحدّد طولها فيها، والقائمة بتتمرّر جوّاها (ما بيضل ولا خيار تحت الكيبورد) */
function fitDlg() {
  const d = document.getElementById('dlg'); if (!d) return;
  const vv = window.visualViewport, h = vv ? vv.height : innerHeight, t = vv ? vv.offsetTop : 0;
  if (!d.open || innerHeight - h < 100) { // مفتوحة بلا كيبورد: بتضل متوسّطة متل العادة
    if (d.hasAttribute('data-kb')) { d.removeAttribute('data-kb'); d.style.removeProperty('--kb-t'); d.style.removeProperty('--kb-h'); }
    return;
  }
  d.style.setProperty('--kb-t', Math.round(t) + 'px'); d.style.setProperty('--kb-h', Math.round(h) + 'px');
  d.setAttribute('data-kb', '');
  // الخانة يلي عم تكتب فيها لازم تضل ظاهرة بعد ما تصغّرت النافذة
  const a = document.activeElement;
  if (a && d.contains(a) && a.matches('input,textarea,select')) a.scrollIntoView({ block: 'nearest' });
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitDlg); visualViewport.addEventListener('scroll', fitDlg); }
addEventListener('resize', fitDlg);
// قائمة منسدلة تحت خانة بحث (مطلقة): ما بتنزل تحت الكيبورد ← طولها بيتحدّد بالمساحة الظاهرة فوقه
// (القياس بوحدات الشاشة والـmax-height بوحدات العنصر، فمنقسم على تكبير الخط A+ إذا كان شغّال).
// always=false: بنضيّق حدّ الـCSS بس إذا المساحة أقل منه (ما منكبّر القائمة)؛ always=true: الطول = المساحة المتاحة دايماً (اقتراحات المواد)
function fitDrop(list, min = 120, always = false) {
  if (!list || list.hidden || !list.isConnected) return;
  if (!always) list.style.maxHeight = '';
  const vv = window.visualViewport, bottom = vv ? vv.height + vv.offsetTop : innerHeight;
  const r = list.getBoundingClientRect(), z = list.offsetHeight ? r.height / list.offsetHeight : 1;
  const room = Math.max(min, (bottom - r.top - 8) / (z > 0.5 && z < 3 ? z : 1));
  if (always || !(parseFloat(getComputedStyle(list).maxHeight) <= room)) list.style.maxHeight = room + 'px';
}
// الخانة واطية والكيبورد مفتوح (ما بيضل مكان للقائمة تحتها): منطلّع الصفحة لفوق لتتّسع لـ3-4 خيارات على الأقل
function dropRoom(inp, need = 200) {
  const vv = window.visualViewport; if (!vv || innerHeight - vv.height < 100) return;
  const tb = document.querySelector('.top'), top = Math.max(tb && getComputedStyle(tb).display !== 'none' ? tb.offsetHeight + 6 : 0, vv.offsetTop + 6);
  const r = inp.getBoundingClientRect(), room = vv.offsetTop + vv.height - r.bottom - 12;
  const dy = Math.min(need - room, r.top - top); // ما منطلّع الخانة تحت الشريط العلوي
  if (dy > 4) window.scrollBy(0, dy);
}
function onAct(view, map) {
  view.onclick = e => {
    const b = e.target.closest('[data-act]');
    if (!b || !view.contains(b) || window.__savingDocument) return;
    const fn = map[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b.dataset.id, b, e); }
  };
}
function printDoc(html) {
  const s = db.settings;
  $('#print').innerHTML = `<div class="pdoc"><div class="phead"><div><h2>${esc(s.company)}</h2><div>${esc(s.address)}</div><div>${esc(s.phone)}</div></div><div>تاريخ الطباعة: ${today()}</div></div>${html}</div>`;
  window.print();
}

/* ------------------------- الموجّه ------------------------- */
const V = {};
const NAV_MAP = { voucher: 'vouchers', invoice: 'invoices', entry: 'journal', report: 'reports' };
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
// دفعات الفاتورة (سندات مربوطة فيها) — بعملة السند، ومحوّلة لليرة
const paidBase = inv => db.vouchers.filter(v => voucherInvoiceId(v) === inv.id).reduce((x, v) => x + voucherAppliedBase(v), 0);
const repTagH = i => esc(repTag(i)); // للـ HTML (اسم المندوب جاي من موبايل تاني — ما منثق فيه)
const typeCls = t => (INV_TYPES[t] ? t : ''); // نوع الفاتورة كـ class: بس من الأنواع المعروفة
// صندوق خاص لكل مندوب (بينعمل عند المدير لما يفعّل موبايله، وبيوصل للمندوب بالمزامنة)
// Prefer a verified account binding. Legacy boxes are accepted only when unique.
function selectRepCashBox(accounts, name, userId) {
  if (!name) return null;
  const bound = userId ? accounts.filter(a => a.repBox && a.repBoxUserId === userId) : [];
  if (bound.length) {
    // Until historical documents and server policies migrate off names, a rename
    // must not silently create a new box or move financial history.
    return bound.length === 1 && bound[0].repBox === name ? bound[0] : null;
  }
  const matches = accounts.filter(a => a.repBox === name);
  return matches.length === 1 && !matches[0].repBoxUserId ? matches[0] : null;
}
const myBox = () => selectRepCashBox(db.accounts, myRep(), window.Cloud && Cloud.info().userId);
function bindApprovedRepBoxes(approved) {
  let changed = false;
  for (const r of approved) {
    const name = String(r.name || '').trim(), userId = r.user_id;
    if (!name || !userId || approved.filter(x => String(x.name || '').trim() === name).length !== 1) continue;
    if (db.accounts.some(a => a.repBoxUserId === userId)) continue;
    const matches = db.accounts.filter(a => a.repBox === name);
    if (matches.length !== 1 || matches[0].repBoxUserId) continue;
    matches[0].repBoxUserId = userId;
    changed = true;
  }
  if (changed) save();
  return changed;
}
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

// مساحة التخزين على هالموبايل: بيانات البرنامج، والمستعمل من المسموح
const mbTxt = b => (b >= 1e9 ? fmt(r2(b / 1e9)) + ' غيغا' : b >= 1e6 ? fmt(r2(b / 1e6)) + ' ميغا' : fmt(Math.max(1, Math.round(b / 1e3))) + ' كيلو');
async function storeUseCard(el) {
  if (!el) return;
  const data = new Blob([JSON.stringify(db)]).size;
  const u = window.Store ? await Store.usage() : null, idb = window.Store && Store.info().idb;
  if (!el.isConnected) return;
  const quota = u && u.quota ? u.quota : (idb ? 0 : 5e6), used = u && u.used ? Math.max(u.used, data) : data;
  const pct = quota ? Math.min(100, used / quota * 100) : 0;
  el.innerHTML = `<p><b>💾 مساحة التخزين على هذا الجهاز</b></p>
    <div class="su-bar"><i style="width:${Math.max(pct, 0.5).toFixed(2)}%"></i></div>
    <p class="muted" style="margin:6px 0 0">بيانات البرنامج: <b>${mbTxt(data)}</b> (${db.invoices.length} فاتورة، ${db.vouchers.length} سند، ${db.items.length} مادة)<br>
    المستخدم: <b>${mbTxt(used)}</b>${quota ? ` من <b>${mbTxt(quota)}</b> مسموح بها (${pct < 0.01 ? 'أقل من 0.01' : fmt(r2(pct))}٪)` : ''}<br>
    ${idb ? '✅ التخزين: IndexedDB (مساحة كبيرة)' : '⚠️ التخزين: القديم (localStorage — حوالي 5 ميغا فقط)'}</p>`;
}

/* ---- باركود نقطة البيع: بينطبع وبيتصوّر بكاميرا موبايل المندوب، بيفتح نقطة البيع بس ---- */
function posQR() {
  modal('📷 باركود نقطة البيع', '<p class="muted">اكتب اسم المندوب — يظهر على فواتيره.</p>' + fields([{ k: 'name', l: 'اسم المندوب', req: 1, full: 1, ph: 'محمد' }]), {
    saveText: 'إنشاء الباركود',
    onSave: d => { const n = String(d.name || '').trim(); if (!n) return false; setTimeout(() => posQRShow(n), 0); },
  });
}
function posQRShow(name) {
  if (typeof qrcode !== 'function') return toast('لم يتم تحميل مكتبة الباركود — حدّث الصفحة', 1);
  const info = window.Cloud ? Cloud.info() : {};
  if (!info.linked || info.member) return toast('يجب تسجيل الدخول بحساب المدير وفتح الشركة (الإعدادات ← المزامنة السحابية)', 1);
  // الباركود ما فيه أي مفتاح: بس رقم الشركة واسم المندوب. الدخول ما بيصير إلا لما المدير يفعّل
  const url = location.origin + location.pathname + '#/pos?name=' + encodeURIComponent(name) + '&c=' + encodeURIComponent(info.company);
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  const svg = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  const box = `<div style="background:#fff;padding:10px;border-radius:12px;max-width:300px;margin:0 auto">${svg}</div>`;
  const f = modal('📷 باركود نقطة البيع — ' + name, `${box}
    <p class="muted" style="margin-top:12px">1. يصوّر المندوب الباركود بكاميرا جهازه ← تظهر لديه رسالة «بانتظار تفعيل المدير».<br>2. يظهر على جهازك شريط في الأعلى: <b>📲 جهاز «${esc(name)}» يطلب فتح نقطة البيع</b> ← اضغط <b>✓ تفعيل</b>.<br>3. تُفتح نقطة البيع على جهاز المندوب تلقائياً — دون إيميل أو كلمة سر.</p>
    <p class="muted">📵 <b>كاميرا المندوب لا تقرأ الباركود؟</b> أرسل له الرابط عبر «🟢 واتساب» في الأسفل، ويفتحه من جهازه — والنتيجة نفسها تماماً.</p>
    <p class="muted">🔒 إذا صوّر شخص غريب الباركود أو فتح الرابط فلن يدخل إلا إذا فعّلته أنت.</p>`,
    { extra: '<button type="button" class="btn pri" id="qrWa">🟢 واتساب</button><button type="button" class="btn" id="qrShare">📤 مشاركة</button><button type="button" class="btn" id="qrCopy">📋 نسخ الرابط</button><button type="button" class="btn" id="qrPrint">🖨 طباعة</button>' });
  // إذا كاميرا موبايل المندوب ما بتقرا الباركود: منبعتله الرابط، وبيفتحه من الموبايل (نفس الشي تماماً)
  const msg = `رابط نقطة البيع (${name}):\n${url}\n\nافتحه في Chrome، ثم يفعّله المدير.`;
  $('#qrWa', f).onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
  $('#qrShare', f).onclick = () => { if (navigator.share) navigator.share({ title: 'نقطة البيع', text: msg }).catch(() => {}); else $('#qrCopy', f).click(); };
  $('#qrCopy', f).onclick = () => (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('✓ تم نسخ الرابط — أرسله إلى المندوب')).catch(() => prompt('انسخ الرابط وأرسله إلى المندوب:', url));
  $('#qrPrint', f).onclick = () => { $('#dlg').close(); printDoc(`<h3 class="ptitle">باركود نقطة البيع — ${esc(name)}</h3><div style="width:260px;margin:20px auto">${svg}</div><p style="text-align:center">صوّر الباركود بكاميرا الجهاز لفتح نقطة البيع</p>`); };
}
// قائمة موبايلات نقطة البيع بالإعدادات (للمدير)
async function posDevsCard(el) {
  if (!el || !window.Cloud) return;
  const info = Cloud.info(); if (!info.linked || info.member) { el.innerHTML = ''; return; }
  let list; try { list = await Cloud.posList(); } catch (e) { el.innerHTML = `<p class="bad">${esc(e.message)}</p>`; return; }
  if (!list.length) { el.innerHTML = '<p class="muted">لا يوجد أي جهاز نقطة بيع بعد.</p>'; return; }
  const colls = new Map((await Cloud.collList()).map(c => [c.user_id, c]));
  const approved = list.filter(r => r.approved).map(r => ({...r, name: colls.get(r.user_id)?.name || r.name}));
  approved.forEach(r => {
    const name = String(r.name || '').trim();
    if (name && approved.filter(x => String(x.name || '').trim() === name).length === 1 &&
        !db.accounts.some(a => a.repBoxUserId === r.user_id)) ensureRepBox(name);
  });
  bindApprovedRepBoxes(approved);
  if (!el.isConnected) return;
  el.innerHTML = '<p><b>📱 أجهزة نقطة البيع</b></p>' + list.map(r => { const c = colls.get(r.user_id); return `<div class="acts" style="align-items:center;margin-bottom:6px"><span>${r.approved ? '🟢' : '⏳'} ${esc(r.name || 'مندوب')}${c ? ` — <small>💰 محصّل ديون (${c.accounts.length} زبون)</small>` : ''}${r.approved ? '' : ' — <small class="muted">بانتظار التفعيل</small>'}</span>
    ${r.approved ? '' : `<button class="btn pri" data-pa="ok" data-u="${r.user_id}">✓ تفعيل</button>`}${c || !r.approved ? `<button class="btn" data-pa="coll" data-u="${r.user_id}">💰 ${c ? 'زبائنه' : 'كمحصّل ديون'}</button>` : ''}${c ? `<button class="btn" data-pa="uncoll" data-u="${r.user_id}">↩️ مندوب عادي</button>` : ''}<button class="btn red" data-pa="no" data-u="${r.user_id}">${r.approved ? '⛔ إيقاف' : '✕ رفض'}</button></div>`; }).join('');
  el.onclick = async e => {
    const b = e.target.closest('[data-pa]'); if (!b) return;
    const r = list.find(x => x.user_id === b.dataset.u) || {}, c = colls.get(b.dataset.u);
    if (b.dataset.pa === 'coll') return collPick(r, c, () => posDevsCard(el));
    if (b.dataset.pa === 'uncoll') {
      if (!confirm(`إعادة «${r.name || 'المحصّل'}» مندوباً عادياً؟\n\nستصل إلى جهازه كل الزبائن والمواد مثل أي مندوب.`)) return;
      try { await Cloud.collUnset(b.dataset.u); toast('✓ عاد مندوباً عادياً'); } catch (err) { toast(err.message, 1); }
      return posDevsCard(el);
    }
    if (b.dataset.pa === 'no' && !confirm('هل أنت متأكد؟ لن يتمكن هذا الجهاز من فتح نقطة البيع، وستُحذف منه بيانات الشركة.\n\nإذا كانت عليه مبيعات لم تُرفع (كان دون إنترنت)، فستبقى محفوظة لديه وتُرفع إذا أعدت تفعيله — أو يرسلها إليك عبر واتساب.')) return;
    b.disabled = true;
    try { if (b.dataset.pa === 'ok') { await Cloud.posApprove(b.dataset.u); ensureRepBox((list.find(r => r.user_id === b.dataset.u) || {}).name); toast('✓ تم التفعيل'); } else { await Cloud.posRevoke(b.dataset.u); toast('✓ تم الإيقاف'); } }
    catch (err) { toast(err.message, 1); }
    Cloud.posNotify(); posDevsCard(el);
  };
}

/* ---- محصّل الديون: المدير بيختار الزباين يلي بيوصلوا لموبايله (والسيرفر ما بيبعتله غيرهن) ---- */
function collPick(r, c, done) {
  const name = r.name || 'المحصّل', sel = new Set(c ? c.accounts : []);
  const E = engine();
  const list = customers().filter(a => !isWalkin(a.id)).map(a => ({ a, bal: debtInfo(a, E).bal }))
    .sort((x, y) => (sel.has(y.a.id) - sel.has(x.a.id)) || y.bal - x.bal || x.a.name.localeCompare(y.a.name, 'ar'));
  const rows = list.map(({ a, bal }) => `<label class="cp-row" data-name="${esc(normAr(a.name + ' ' + (a.phone || '')))}"><input type="checkbox" value="${esc(a.id)}"${sel.has(a.id) ? ' checked' : ''}>
    <span class="cp-nm">${esc(a.name)}</span><span class="cp-bal${bal > 0 ? ' bad' : ''}">${bal ? fmt(bal) : '—'}</span></label>`).join('');
  const f = modal(`💰 زبائن ${name} (تحصيل ديون)`, `<p class="muted">اختر الزبائن الذين تريد أن يحصّل منهم. <b>لا يصل إلى جهازه غيرهم</b> — لا بقية الزبائن ولا المواد ولا الأسعار. يستطيع قبض دفعات منهم (تُسجَّل في صندوقه) ومراسلتهم عبر واتساب.</p>
    <input class="search" id="cpQ" placeholder="🔎 بحث بالاسم أو الهاتف" autocomplete="off">
    <p class="muted" id="cpN"></p><div class="cp-list">${rows || '<p class="muted">لا يوجد زبائن بعد</p>'}</div>`,
  { saveText: c ? 'حفظ' : '✓ تفعيل كمحصّل', onSave: () => {
    const ids = $$('.cp-list input:checked', f).map(i => i.value);
    if (!ids.length) { toast('اختر زبوناً واحداً على الأقل', 1); return false; }
    const b = $('button.pri', f); b.disabled = true;
    (c ? Cloud.collSet(r.user_id, c.name, ids) : Cloud.collApprove(r.user_id, ids))
      .then(x => {
        if (x === 'notfound') throw new Error('الطلب لم يعد موجوداً — اطلب منه فتح الرابط من جديد');
        ensureRepBox(c ? c.name : name); $('#dlg').close();
        toast(c ? `✓ أصبح لديه ${ids.length} زبون — تتحدّث قائمته تلقائياً` : `✓ تم تفعيل ${name} لتحصيل ${ids.length} زبون`);
        Cloud.posNotify(); if (done) done();
      })
      .catch(err => { toast(err.message, 1); b.disabled = false; });
    return false;
  } });
  const cnt = () => { $('#cpN', f).textContent = `✔️ المحدد: ${$$('.cp-list input:checked', f).length} زبون`; };
  f.addEventListener('change', cnt); cnt();
  $('#cpQ', f).oninput = e => { const q = normAr(e.target.value); $$('.cp-row', f).forEach(x => (x.style.display = x.dataset.name.includes(q) ? '' : 'none')); $('.cp-list', f).scrollTop = 0; };
}

let keepScrollY = null;
// أول صفحة بعد ما فتح البرنامج (أو رجع حمّل لحالو بنص الشغل)
let booted = false;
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
// فواتير وسندات المندوب على زبون ضافه هو (ما وصل للمدير): بتصير على «زبون عام» — بلا ما يتغيّر ولا مبلغ
function fixOrphans() {
  if (isSeller() || !db.accounts.some(a => a.id === 'customers')) return 0;
  // وقت التنزيل من السحابة الحسابات ممكن تكون لسا ما وصلت كلها — منستنى يخلص
  if (window.Cloud) { const ci = Cloud.info(); if (ci.busy || (ci.linked && !ci.lastSync)) return 0; }
  const ids = new Set(db.accounts.map(a => a.id)), lost = id => id && !ids.has(id);
  const inv = db.invoices.filter(i => i.rep && ['sale', 'saleReturn'].includes(i.type) && lost(i.party));
  const vs = db.vouchers.filter(v => v.rep && lost(v.acc));
  if (!inv.length && !vs.length) return 0;
  const wk = ensureWalkin(); if (!wk) return 0;
  inv.forEach(i => { i.party = wk.id; });
  vs.forEach(v => { v.acc = wk.id; });
  save();
  return inv.length + vs.length;
}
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
  if (window.__savingDocument) { if (location.hash !== curHash) history.replaceState(null, '', curHash || '#/'); return; }
  { const n = fixOrphans(); if (n) setTimeout(() => toast(`👤 ${n} فاتورة/سند من المندوب كانت على زبون جديد لم يصلك — نُقلت إلى «${WALKIN_NAME}»`), 600); }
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

/* ---- بحث بقائمة الزباين/الموردين: خانة بحث فوق كل قائمة «العميل/المورد» ---- */
function enhancePartySelect(sel) {
  if (sel.dataset.sx) return;
  sel.dataset.sx = '1';
  const box = document.createElement('div'); box.className = 'sx';
  box.innerHTML = '<input class="sx-in" type="search" placeholder="🔎 ابحث عن الاسم أو الهاتف" autocomplete="off" enterkeyhint="search"><div class="sx-list" hidden></div>';
  sel.parentNode.insertBefore(box, sel);
  const inp = box.firstChild, list = box.lastChild;
  let res = [];
  const choose = o => {
    sel.value = o.value;
    sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
    inp.value = ''; list.hidden = true; inp.blur(); toast('✓ ' + o.text);
  };
  const show = () => {
    const qn = normAr(inp.value); if (!qn) { list.hidden = true; return; }
    const ws = qn.split(/\s+/);
    res = [...sel.options].filter(o => o.value).map(o => {
      const a = acc(o.value) || {}, hay = normAr(o.text + ' ' + (a.phone || '') + ' ' + (a.code || ''));
      if (!ws.every(w => hay.includes(w))) return null;
      return [normAr(a.name || o.text).startsWith(qn) ? 0 : 1, o];
    }).filter(Boolean).sort((x, y) => x[0] - y[0]).slice(0, 30).map(x => x[1]);
    const exact = res.some(o => normAr(acc(o.value)?.name || '') === qn);
    list.innerHTML = res.map((o, i) => `<button type="button" data-i="${i}">${esc(o.text)}${acc(o.value)?.phone ? ` <small>${esc(acc(o.value).phone)}</small>` : ''}</button>`).join('')
      + (exact || isSeller() ? '' : `<button type="button" class="sx-add" data-add="1">➕ إضافة «${esc(inp.value.trim())}» ك${kindOf() === 'suppliers' ? 'مورد' : 'زبون'} جديد</button>`);
    list.hidden = false; list.scrollTop = 0; dropRoom(inp); fitDrop(list);
  };
  // الكيبورد طلع/نزل والقائمة ظاهرة: منعيد ضبط طولها (وبنبطّل المراقبة إذا الخانة انشالت من الصفحة)
  if (window.visualViewport) {
    const onVV = () => { if (!box.isConnected) return visualViewport.removeEventListener('resize', onVV); fitDrop(list); };
    visualViewport.addEventListener('resize', onVV);
  }
  inp.addEventListener('input', show);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (res[0]) choose(res[0]); else if (inp.value.trim()) addNew(); } });
  inp.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 150));
  list.addEventListener('mousedown', e => e.preventDefault());
  // زبون/مورد جديد من نفس المكان
  const kindOf = () => sel.dataset.kind || ([...sel.options].some(o => o.value && isUnder(o.value, 'suppliers')) ? 'suppliers' : 'customers');
  const addNew = () => {
    const name = inp.value.trim(); if (!name) return;
    if (isSeller()) return toast(NO_NEW_PARTY, 1);
    const parent = kindOf(), p = acc(parent); if (!p) return toast('لم يُعثر على حساب ' + (parent === 'suppliers' ? 'الموردين' : 'العملاء'), 1);
    const na = { id: uid(), code: nextCode(p), name, type: p.type, parent, group: false, phone: '', address: '', notes: '', aliases: [] };
    db.accounts.push(na); save();
    const o = new Option(na.code + ' - ' + na.name, na.id); sel.add(o);
    choose(o); toast(`✅ تمت إضافة ${parent === 'suppliers' ? 'المورد' : 'الزبون'}: ${name}`);
  };
  list.addEventListener('click', e => {
    if (e.target.closest('[data-add]')) return addNew();
    const b = e.target.closest('button[data-i]'); if (b) choose(res[+b.dataset.i]);
  });
}
new MutationObserver(() => document.querySelectorAll('select[name=party]:not([data-sx])').forEach(enhancePartySelect))
  .observe(document.body, { childList: true, subtree: true });
