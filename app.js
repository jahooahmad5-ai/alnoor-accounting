'use strict';
/* =====================================================================
   دفتر — برنامج محاسبة بسيط يعمل في المتصفح (PWA)
   - البيانات محفوظة أولاً على الجهاز (IndexedDB، وإذا ما توفّر localStorage)، ومع السحابة بتتزامن (cloud.js)
   - القيود تتولّد تلقائياً من الفواتير والسندات (قيد مزدوج)
   - المخزون بطريقة الجرد المستمر وكلفة المتوسط المرجّح
   ===================================================================== */
const APP_NAME = 'النور للمحاسبة';
const APP_VERSION = '7.64';

/* ------------------------- أدوات عامة ------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const AR_DIG = '٠١٢٣٤٥٦٧٨٩';
const num = v => {
  if (typeof v === 'number') return isFinite(v) ? v : 0; // الأرقام الجاهزة دغري (أسرع بكتير)
  const n = parseFloat(String(v ?? '').replace(/[٠-٩]/g, d => AR_DIG.indexOf(d)).replace(/٫/g, '.').replace(/[,،\s]/g, ''));
  return isFinite(n) ? n : 0;
};
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const fmt = n => { const x = r2(n || 0); return (x === 0 ? 0 : x).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* تطبيع النص العربي للبحث: أ إ آ ← ا، ة ← ه، ى ← ي، وإزالة التشكيل */
const normAr = s => String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[٠-٩]/g, d => AR_DIG.indexOf(d)).trim();
// حجم بيانات للعرض: كيلو / ميغا / غيغا
const mbTxt = b => (b >= 1e9 ? fmt(r2(b / 1e9)) + ' غيغا' : b >= 1e6 ? fmt(r2(b / 1e6)) + ' ميغا' : fmt(Math.max(1, Math.round(b / 1e3))) + ' كيلو');
const isoLocal = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => isoLocal(new Date());
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return isoLocal(d); };
const byCode = (a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true });
const clone = o => JSON.parse(JSON.stringify(o));
const cur = () => db.settings.currency;
/* العملة القديمة (قبل حذف الصفرين): يُعرض المعادل بجانب المبالغ */
const oldOn = () => db.settings.showOld === '1';
const oldF = () => num(db.settings.oldFactor) || 100;
const oldAmt = base => fmt(base * oldF());
const oldTxt = base => (oldOn() && base ? `بالقديم: ${oldAmt(base)}` : '');
/* العملة الثانية (الدولار) وسعر الصرف */
const FX = () => ({ sym: db.settings.currency2 || '$', name: db.settings.currency2Name || 'دولار أمريكي', rate: num(db.settings.rate) });
const docRate = d => (d && d.cur === 'fx' ? num(d.rate) : 1);
const docSym = d => (d && d.cur === 'fx' ? FX().sym : cur());
const docCurName = d => (d && d.cur === 'fx' ? FX().name : db.settings.currencyName);
const curOpts = () => [['base', `${db.settings.currencyName} (${cur()})`], ['fx', `${FX().name} (${FX().sym})`]];
const fxNote = d => (d && d.cur === 'fx' ? ` (${fmt(d.amount ?? invTotals(d).net)} ${FX().sym} × ${fmt(d.rate)})` : '');

function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  // فوق أي نافذة مفتوحة (النوافذ بتغطّي كل شي تحتها — كانت الرسالة تنخفى وراها)
  if (t.showPopover) { try { if (!t.popover) t.popover = 'manual'; if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch (e) { /* */ } }
  clearTimeout(t._t); t._t = setTimeout(() => (t.className = ''), 2800);
}

/* تفقيط: تحويل الرقم إلى كلمات عربية */
function tafqeet(value) {
  let n = Math.floor(Math.abs(value));
  const cents = Math.round((Math.abs(value) - n) * 100);
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hund = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'];
  const three = x => {
    const h = Math.floor(x / 100), r = x % 100, p = [];
    if (h) p.push(hund[h]);
    if (r) { if (r < 20) p.push(ones[r]); else { const o = r % 10, t = Math.floor(r / 10); p.push(o ? ones[o] + ' و' + tens[t] : tens[t]); } }
    return p.join(' و');
  };
  const sc = [null, ['ألف', 'ألفان', 'آلاف', 'ألفاً'], ['مليون', 'مليونان', 'ملايين', 'مليوناً'], ['مليار', 'ملياران', 'مليارات', 'ملياراً']];
  if (n === 0) return 'صفر';
  const parts = []; let i = 0;
  while (n > 0 && i < 4) {
    const g = n % 1000;
    if (g) {
      let s;
      if (i === 0) s = three(g);
      else {
        const [one, two, few, many] = sc[i], r = g % 100;
        if (g === 1) s = one; else if (g === 2) s = two;
        else if (r >= 3 && r <= 10) s = three(g) + ' ' + few;
        else if (r >= 11) s = three(g) + ' ' + many;
        else s = three(g) + ' ' + one;
      }
      parts.unshift(s);
    }
    n = Math.floor(n / 1000); i++;
  }
  return parts.join(' و');
}
function moneyWords(value, doc) {
  const cents = Math.round((Math.abs(value) - Math.floor(Math.abs(value))) * 100);
  const sub = doc && doc.cur === 'fx' ? 'سنت' : 'قرش';
  return `فقط ${tafqeet(value)} ${docCurName(doc)}${cents ? ` و${tafqeet(cents)} ${sub}` : ''} لا غير`;
}

/* ------------------------- قاعدة البيانات ------------------------- */
const KEY = 'daftar-db-v1';
const ACC_TYPES = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصاريف' };
const INV_TYPES = { sale: 'فاتورة مبيع', purchase: 'فاتورة شراء', saleReturn: 'مرتجع مبيع', purchaseReturn: 'مرتجع شراء' };
// مصدر القيد (بدفتر اليومية وكشف الحساب)
const SRC = { manual: 'يدوي', invoice: 'فاتورة', voucher: 'سند', stock: 'مستودع', transfer: 'نقل بضاعة' };
const DEBIT_NATURE = ['asset', 'expense'];

// [id, code, name, type, parent, group]
const DEF_ACCOUNTS = [
  ['assets', '1', 'الأصول', 'asset', null, 1],
  ['curAssets', '11', 'الأصول المتداولة', 'asset', 'assets', 1],
  ['cashGroup', '111', 'النقدية', 'asset', 'curAssets', 1],
  ['cash', '1111', 'الصندوق الرئيسي', 'asset', 'cashGroup'],
  ['bank', '1112', 'البنك', 'asset', 'cashGroup'],
  ['customers', '112', 'العملاء', 'asset', 'curAssets', 1],
  ['inventory', '113', 'المخزون', 'asset', 'curAssets'],
  ['fixedAssets', '12', 'الأصول الثابتة', 'asset', 'assets', 1],
  ['furniture', '121', 'الأثاث والتجهيزات', 'asset', 'fixedAssets'],
  ['liabilities', '2', 'الخصوم', 'liability', null, 1],
  ['suppliers', '21', 'الموردون', 'liability', 'liabilities', 1],
  ['loans', '22', 'القروض', 'liability', 'liabilities'],
  ['equity', '3', 'حقوق الملكية', 'equity', null, 1],
  ['capital', '31', 'رأس المال', 'equity', 'equity'],
  ['owner', '32', 'جاري الشريك', 'equity', 'equity'],
  ['revenue', '4', 'الإيرادات', 'revenue', null, 1],
  ['sales', '41', 'المبيعات', 'revenue', 'revenue'],
  ['otherRev', '42', 'إيرادات أخرى', 'revenue', 'revenue'],
  ['expenses', '5', 'المصاريف', 'expense', null, 1],
  ['cogs', '51', 'تكلفة البضاعة المباعة', 'expense', 'expenses'],
  ['salaries', '52', 'الرواتب والأجور', 'expense', 'expenses'],
  ['rent', '53', 'الإيجار', 'expense', 'expenses'],
  ['utilities', '54', 'كهرباء وماء واتصالات', 'expense', 'expenses'],
  ['general', '55', 'مصاريف عامة', 'expense', 'expenses'],
];

function seed() {
  return {
    version: 1,
    settings: { company: 'اسم المنشأة', address: '', phone: '', currency: 'ل.س', currencyName: 'ليرة سورية', currency2: '$', currency2Name: 'دولار أمريكي', rate: '', showOld: '1', oldFactor: 100, paperWidth: '80', receiptFooter: '', startDate: new Date().getFullYear() + '-01-01' },
    accounts: DEF_ACCOUNTS.map(([id, code, name, type, parent, group]) => ({ id, code, name, type, parent, group: !!group, sys: true })),
    items: [], groups: [], invoices: [], vouchers: [], entries: [], transfers: [], seq: {},
  };
}
function load() {
  try {
    const d = JSON.parse(window.Store ? Store.read() : localStorage.getItem(KEY));
    if (d && Array.isArray(d.accounts)) { const s = seed(); return { ...s, ...d, settings: { ...s.settings, ...d.settings } }; }
  } catch (e) { /* بيانات تالفة */ }
  return seed();
}
let db = load();
let _eng = null;
let lastSaveAt = 0;
function save() {
  // تبويب تاني صار هو الشغّال: هون ما منكتب شي (حتى ما نمسح شغل التبويب التاني)
  if (window.__tabInactive) { toast('📑 البرنامج مفتوح في مكان آخر — هذه الشاشة متوقفة', 1); return; }
  // الاشتراك خلص: البرنامج للقراءة بس — ما منحفظ شي (والسيرفر كمان بيرفض)
  if (readOnly()) { if (typeof booted !== 'undefined' && booted) expiredStop(); return; }
  lastSaveAt = Date.now();
  _eng = null; _acc = null;
  try { const j = JSON.stringify(db); if (window.Store) Store.write(j); else localStorage.setItem(KEY, j); }
  catch (e) { toast('تعذّر الحفظ: مساحة التخزين ممتلئة', 1); }
  $('#coName').textContent = db.settings.company;
  if (window.Cloud) Cloud.track();
}
const nextNo = k => (db.seq[k] = (db.seq[k] || 0) + 1);
// رقم مستند جديد: المحجوز من السيرفر (ما بيتكرر بين الأجهزة)، وإذا ما في (بلا نت) رقم محلي معلّم (nl) بيتصلّح إذا تكرر
const linkedCloud = () => !!(window.Cloud && Cloud.info().linked);
// الجهاز تابع لشركة على السحابة (حتى لو الجلسة منتهية هلق): الرقم المحلي ممكن يتكرر مع جهاز تاني، فمنعلّمه
const cloudCompany = () => { if (!window.Cloud) return false; const i = Cloud.info(); return !!(i.linked || (i.configured && i.company)); };
function newNo(k) {
  const n = window.Cloud && Cloud.take ? Cloud.take(k) : 0;
  if (n) { db.seq[k] = Math.max(num(db.seq[k]), n); return { no: n }; }
  const o = { no: nextNo(k) };
  if (cloudCompany()) { o.nl = 1; if (linkedCloud()) setTimeout(() => Cloud.reserve(k), 300); }
  return o;
}
const reserveNo = k => { if (window.Cloud && Cloud.reserve) Cloud.reserve(k); };

/* ------------------------- الحسابات ------------------------- */
// فهرس الحسابات (بحث بالرقم + أولاد كل حساب): أسرع بكتير مع آلاف الزباين.
// بيتجدّد لحاله إذا تغيّرت قائمة الحسابات (حساب انضاف أو انحذف)، ومع كل حفظ أو مزامنة
let _acc = null;
const accIx = () => {
  const A = db.accounts;
  if (_acc && _acc.arr === A && _acc.n === A.length) return _acc;
  const byId = new Map(), kids = new Map();
  for (const a of A) { byId.set(a.id, a); const p = a.parent ?? null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(a); }
  for (const l of kids.values()) l.sort(byCode);
  return (_acc = { arr: A, n: A.length, byId, kids });
};
const acc = id => accIx().byId.get(id);
const accName = id => acc(id)?.name || '';
const children = id => (accIx().kids.get(id ?? null) || []).slice();
const isGroup = a => !!a && (a.group || accIx().kids.has(a.id));
const isUnder = (id, root) => { let a = acc(id); while (a) { if (a.id === root) return true; a = acc(a.parent); } return false; };
const descendants = id => { const out = [id]; children(id).forEach(c => out.push(...descendants(c.id))); return out; };
// الحساب «المحذوف» ما بينمسح من البيانات: بينأرشف (archived) وبيختفي من القوائم — هيك إذا جهاز تاني كان مسجّل عليه شي وهو بلا نت ما بيضيع
const postable = () => db.accounts.filter(a => !isGroup(a) && !a.archived).sort(byCode);
const cashAccounts = () => postable().filter(a => isUnder(a.id, 'cashGroup'));
const customers = () => postable().filter(a => isUnder(a.id, 'customers'));
const suppliers = () => postable().filter(a => isUnder(a.id, 'suppliers'));
// «زبون عام»: زبون ثابت للبيع المباشر — دايماً نقدي وما بيصير عليه حساب (ما بيكون آجل أبداً)
const WALKIN_NAME = 'زبون عام';
const MAX_UP = 0.15; // أعلى زيادة مسموحة على سعر المبيع ببطاقة المادة
const MAX_DOWN = 0.15; // أكبر نزلة مسموحة تحت سعر المبيع ببطاقة المادة (تحت سعر الشراء مسموح إذا ضمنها)
const minSell = it => r2(num(it.sellPrice) * (1 - MAX_DOWN));
const maxSell = it => r2(num(it.sellPrice) * (1 + MAX_UP));
const AUTO_BUY = 0.80; // إذا نسيت سعر الشراء: سعر الشراء = سعر المبيع ناقص 20٪
// تكميل أسعار البطاقة الناقصة: سعر المبيع من سعر فاتورة الزبون، وسعر الشراء من سعر المبيع
// الفرق بين سعر الشراء وسعر المبيع ما بيزيد عن 20٪ من سعر المبيع (بالاتجاهين)
const MAX_GAP = 0.20;
const priceBad = (sell, buy) => num(sell) > 0 && num(buy) > 0 && Math.abs(num(sell) - num(buy)) > num(sell) * MAX_GAP + 0.001;
const priceBadMsg = (name, sell, buy) => `يجب تعديل الأسعار${name ? ': ' + name : ''} — سعر الشراء ${fmt(num(buy))} وسعر المبيع ${fmt(num(sell))}، ويجب ألا يزيد الفرق بينهما عن 20٪ (أي أن يكون سعر الشراء بين ${fmt(r2(num(sell) * (1 - MAX_GAP)))} و ${fmt(r2(num(sell) * (1 + MAX_GAP)))})`;
function fillPrices(it, salePrice) {
  let ch = false;
  if (isSeller()) return ch; // المندوب ما بيعدّل بطاقات المواد
  if (!num(it.sellPrice) && num(salePrice) > 0) { it.sellPrice = r2(num(salePrice)); ch = true; }
  if (!num(it.buyPrice) && num(it.sellPrice) > 0) { it.buyPrice = r2(num(it.sellPrice) * AUTO_BUY); it.autoBuy = it.buyPrice; it.buyOk = 0; ch = true; }
  return ch;
}
// سعر شراء مو حقيقي: انعبّى لحاله (المبيع − 20٪) وما حدا عدّله، أو ما في سعر شراء أبداً
// buyOk: إنت أكّدته (من 💾 أو كتبته ببطاقة المادة) ← حقيقي حتى لو طلع بالصدفة = المبيع − 20٪
const buyAuto = it => {
  const b = num(it.buyPrice), sp = num(it.sellPrice);
  if (!b) return 'none';
  if (it.buyOk) return '';
  if ((num(it.autoBuy) && num(it.autoBuy) === b) || (sp > 0 && b === r2(sp * AUTO_BUY))) return 'auto';
  return '';
};
const isWalkin = id => { const a = acc(id); return !!a && (a.walkin || a.id === 'walkin'); };
function ensureWalkin() {
  let a = customers().find(x => x.walkin || x.id === 'walkin')
    || customers().find(x => String(x.name || '').replace(/\s+/g, ' ').trim() === WALKIN_NAME);
  if (a) { if (!a.walkin) { a.walkin = true; save(); } return a; }
  // «زبون عام» مأرشف (من نسخة كانت بتسمح تحذفه): منرجّعه — ما منعمل واحد تاني بنفس الرقم
  a = db.accounts.find(x => x.archived && (x.walkin || x.id === 'walkin'));
  if (a) { delete a.archived; save(); return a; }
  const p = acc('customers'); if (!p) return null;
  a = { id: 'walkin', code: nextCode(p), name: WALKIN_NAME, type: p.type, parent: 'customers', group: false, walkin: true, phone: '', address: '', notes: 'زبون البيع المباشر — نقدي دائماً', aliases: [] };
  db.accounts.push(a); save();
  return a;
}
function treeOrder() { const out = []; const walk = (p, d) => children(p).forEach(a => { if (a.archived) return; out.push({ a, d }); walk(a.id, d + 1); }); walk(null, 0); return out; }
function nextCode(p) {
  const kids = children(p.id);
  const w = kids.length ? Math.max(1, kids[0].code.length - p.code.length) : (['customers', 'suppliers'].includes(p.id) || p.code.length >= 3 ? 3 : 1);
  let max = 0;
  kids.forEach(k => { if (k.code.startsWith(p.code)) { const n = parseInt(k.code.slice(p.code.length), 10) || 0; if (n > max) max = n; } });
  return p.code + String(max + 1).padStart(w, '0');
}
function hasMoves(id) {
  return engine().entries.some(e => e.lines.some(l => l.acc === id))
    || db.invoices.some(i => i.party === id || i.cashAcc === id)
    || db.vouchers.some(v => v.acc === id || v.cashAcc === id);
}
const accOpts = (list, empty) => (empty ? [['', empty]] : []).concat(list.map(a => [a.id, a.code + ' - ' + a.name]));
/* ---- حسابات ناقصة أو مأرشفة وعليها حركات: بتنصلّح لحالها قبل كل صفحة (route) ---- */
// فواتير وسندات على حساب مش موجود هون (زبون انحذف من جهاز تاني وهو مستعمل، أو ضافه المندوب على موبايله وما وصل):
// كانت تنتقل على «زبون عام» — والدين يضيع بين زبائن البيع النقدي. هلق منعمل حساب بنفس الرقم «حساب غير معروف»
// (الدين بيضل ظاهر لحاله، والمدير بيعدّل الاسم)، والحساب المأرشف يلي وصله حركات بيرجع يبيّن
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
function fixOrphans() {
  if (isSeller() || !db.accounts.some(a => a.id === 'customers')) return null;
  let back = 0, made = 0;
  for (const a of db.accounts) {
    if (!a.archived || a.group || !hasMoves(a.id)) continue;
    delete a.archived; back++;
    for (let p = acc(a.parent); p && p.archived; p = acc(p.parent)) delete p.archived;
  }
  // وقت التنزيل من السحابة الحسابات ممكن تكون لسا ما وصلت كلها — منستنى يخلص
  const ci = window.Cloud ? Cloud.info() : null;
  if (!ci || !(ci.busy || (ci.linked && !ci.lastSync))) {
    const ids = new Set(db.accounts.map(a => a.id)), lost = id => id && !ids.has(id) && SAFE_ID.test(id);
    const want = new Map();
    db.invoices.forEach(i => { if (lost(i.party) && !want.has(i.party)) want.set(i.party, { parent: ['purchase', 'purchaseReturn'].includes(i.type) ? 'suppliers' : 'customers', rep: i.rep || '' }); });
    db.vouchers.forEach(v => { if (lost(v.acc) && !want.has(v.acc)) want.set(v.acc, { parent: v.type === 'payment' && !v.rep ? 'suppliers' : 'customers', rep: v.rep || '' }); });
    for (const [id, w] of want) {
      const p = acc(w.parent) || acc('customers'); if (!p) continue;
      db.accounts.push({ id, code: nextCode(p), name: `حساب غير معروف — ${w.rep ? 'من المندوب ' + w.rep : 'من جهاز آخر'}`, type: p.type, parent: p.id, group: false, phone: '', address: '', aliases: [], restored: Date.now(),
        notes: 'أُنشئ تلقائياً: وصلت عليه فواتير أو سندات من جهاز آخر وهو غير موجود هنا (حُذف أو لم يصل) — عدّل الاسم' });
      made++;
    }
  }
  if (!back && !made) return null;
  save();
  return { back, made };
}

/* ------------------------- المواد: الباركود والأنواع والمجموعات (بيانات بس — الشاشات بـ app/items.js) ------------------------- */
const parseCodes = txt => [...new Set(String(txt || '').split(/[\n,،;\s]+/).map(x => x.trim()).filter(Boolean))];
const itemCodes = i => [i.code, ...(i.barcodes || []), ...Object.keys(i.vcodes || {})].filter(Boolean);
// باركود خاص بنوع تحت البند (vcodes: {باركود: اسم النوع}) ← اسم النوع، وإلا ''
const codeVariant = (it, c) => (it && it.vcodes && Object.prototype.hasOwnProperty.call(it.vcodes, c) ? it.vcodes[c] : '');
// خانة «الأنواع»: كل سطر «اسم النوع» أو «اسم النوع = باركود» (أو أكتر من باركود)
const variantsText = it => (it.variants || []).map(v => { const cs = Object.keys(it.vcodes || {}).filter(c => it.vcodes[c] === v); return cs.length ? `${v} = ${cs.join(' ')}` : v; }).join('\n');
const parseVariants = txt => {
  const variants = [], vcodes = {};
  String(txt || '').split(/\n+/).forEach(ln => {
    const [nm, ...rest] = ln.split('='); const v = nm.trim(); if (!v) return;
    if (!variants.includes(v)) variants.push(v);
    parseCodes(rest.join('=')).forEach(c => { vcodes[c] = v; });
  });
  return { variants, vcodes };
};
// اسم المادة بالفاتورة: اسم البند + النوع الحقيقي إذا مختار — «بسكوت 1000 (ويفر شوكولا)»
const lineName = (l, it) => ((it && it.name) || '') + (l && l.vn ? ` (${l.vn})` : '');
const findByCode = c => { c = String(c || '').trim(); return c ? db.items.find(i => itemCodes(i).includes(c)) : null; };
function nextItemCode() { const m = db.items.reduce((x, i) => Math.max(x, parseInt(i.code, 10) || 0), 0); return String(m + 1).padStart(3, '0'); }

/* ------------------------- مجموعات المواد (رئيسية ← فرعية) ------------------------- */
const grp = id => db.groups.find(g => g.id === id);
const grpKids = id => db.groups.filter(g => (g.parent || null) === (id || null)).sort(byCode);
const grpDesc = id => { const out = [id]; grpKids(id).forEach(k => out.push(...grpDesc(k.id))); return out; };
const grpTree = () => { const out = []; const walk = (p, d) => grpKids(p).forEach(g => { out.push({ g, d }); walk(g.id, d + 1); }); walk(null, 0); return out; };
const grpPath = id => { const p = []; let g = grp(id), n = 0; while (g && n++ < 20) { p.unshift(g.name); g = grp(g.parent); } return p.join(' › '); };
const grpOpts = (empty = '— بدون مجموعة —') => [['', empty], ...grpTree().map(({ g, d }) => [g.id, '   '.repeat(d) + (d ? '↳ ' : '') + g.code + ' ' + g.name])];
const grpItems = id => { const ids = new Set(grpDesc(id)); return db.items.filter(i => ids.has(i.group)); };
function nextGrpCode(parentId) {
  const p = grp(parentId), prefix = p ? p.code : '', w = p ? 2 : 3;
  let max = 0;
  grpKids(parentId).forEach(s => { if (s.code.startsWith(prefix)) { const n = parseInt(s.code.slice(prefix.length), 10) || 0; if (n > max) max = n; } });
  return prefix + String(max + 1).padStart(w, '0');
}

/* ------------------------- محرك الترحيل -------------------------
   يبني كل القيود من: بضاعة أول المدة + الفواتير + السندات + القيود اليدوية
   ويحسب أرصدة المواد وكلفتها بالمتوسط المرجّح                         */
const invTotals = inv => {
  const gross = r2(inv.lines.reduce((s, l) => s + num(l.qty) * num(l.price), 0));
  const disc = r2(num(inv.discount)), add = r2(num(inv.addition));
  return { gross, disc, add, net: r2(gross - disc + add) };
};
// دفعات الفاتورة (سندات مربوطة فيها) — بعملة السند، ومحوّلة لليرة
const paidBase = inv => db.vouchers.filter(v => v.inv === inv.id).reduce((x, v) => x + num(v.amount) * docRate(v), 0);
/* ---- سيارة المندوب: البضاعة يلي معه ----
   db.settings.cars = { 'اسم المندوب': { since: وقت التشغيل, block: '1' (منع البيع أكتر من اللي معه) } }
   فواتير المندوب (من وقت ما انشغّلت سيارته) بتنقص من بضاعة سيارته، وغيرها من المحل.
   النقل بين المحل والسيارة ما إله قيد (نفس البضاعة ونفس الكلفة) — بس «عجز» (loss) بيطلع من المخزون على الكلفة */
const SHOP = 'shop', LOSS = 'loss';
const carKey = name => 'car:' + name;
const cars = () => (db.settings.cars && typeof db.settings.cars === 'object' ? db.settings.cars : {});
const carNames = () => Object.keys(cars());
const locOf = inv => {
  const c = inv && inv.rep && cars()[inv.rep];
  if (!c || (inv.type !== 'sale' && inv.type !== 'saleReturn')) return SHOP;
  const t = num(inv.created) || Date.parse(inv.date + 'T23:59') || 0;
  return t >= num(c.since) && (!c.until || t < num(c.until)) ? carKey(inv.rep) : SHOP;
};
const locName = k => (k === SHOP ? 'المحل' : k === LOSS ? 'عجز (خسارة)' : String(k || '').startsWith('car:') ? 'سيارة ' + String(k).slice(4) : '؟');
function engine() {
  if (_eng) return _eng;
  const E = [], stock = {}, moves = [];
  const S = id => stock[id] || (stock[id] = { qty: 0, avg: 0, loc: {} });
  const mvLoc = (s, k, d) => { s.loc[k] = r2((s.loc[k] || 0) + d); };
  const sd = db.settings.startDate;

  let openVal = 0;
  db.items.forEach(it => {
    const q = num(it.openQty), c = num(it.openCost), s = S(it.id);
    s.qty = q; s.avg = c; if (q) mvLoc(s, SHOP, q);
    if (q) { moves.push({ item: it.id, date: sd, kind: 'open', label: 'رصيد أول المدة', in: q, out: 0, price: c, val: q * c, cost: q * c }); openVal += q * c; }
  });
  if (r2(openVal)) E.push({ id: 'open-stock', no: '—', date: sd, desc: 'بضاعة أول المدة', src: 'stock', lines: [{ acc: 'inventory', dr: r2(openVal), cr: 0 }, { acc: 'capital', dr: 0, cr: r2(openVal) }] });

  // كلفة القطع يلي انباعت وما في منها بالمستودع (الكمية راحت عالسالب — يعني في فاتورة شراء ما انعملت):
  // سعر الشراء بالبطاقة، وإذا ما في: آخر كلفة معروفة، وإذا ما في: سعر المبيع − 20٪ — بدل ما تنحسب صفر ويطلع كل المبيع ربح
  const IT = new Map(db.items.map(it => [it.id, it]));
  const estCost = (id, unitVal, avg) => { const it = IT.get(id) || {}; return num(it.buyPrice) || (avg > 0 ? avg : 0) || r2(num(it.sellPrice) * AUTO_BUY) || unitVal * AUTO_BUY; };
  // الفواتير والنقل سوا بترتيب الوقت (النقل ما إله «early»)
  const docs = [...db.invoices, ...(db.transfers || []).filter(t => t && Array.isArray(t.lines) && t.from && t.to).map(t => ({ ...t, _tr: 1 }))]
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || (b.early ? 1 : 0) - (a.early ? 1 : 0) || (a.created || 0) - (b.created || 0));
  for (const inv of docs) {
    if (inv._tr) {
      // نقل بضاعة: من مكان لمكان (بلا قيد)، أو عجز: بيطلع من المخزون على الكلفة
      const lossTo = inv.to === LOSS, lab = `نقل بضاعة رقم ${inv.no}: ${locName(inv.from)} ← ${locName(inv.to)}`;
      let lc = 0;
      for (const l of inv.lines || []) {
        const s = S(l.item), q = num(l.qty); if (!q) continue;
        mvLoc(s, inv.from, -q);
        if (lossTo) { s.qty -= q; lc += q * s.avg; moves.push({ item: l.item, date: inv.date, kind: 'loss', label: lab, tref: inv.id, in: 0, out: q, price: s.avg, val: q * s.avg, cost: q * s.avg }); }
        else { mvLoc(s, inv.to, q); moves.push({ item: l.item, date: inv.date, kind: 'transfer', label: `${lab} (${fmt(q)})`, tref: inv.id, in: 0, out: 0, moved: q, from: inv.from, to: inv.to, price: 0, val: 0, cost: 0 }); }
      }
      if (lossTo && r2(lc)) E.push({ id: 'tr-' + inv.id, no: inv.no, date: inv.date, desc: `عجز بضاعة (${locName(inv.from)}) — نقل رقم ${inv.no}${inv.note ? ' — ' + inv.note : ''}`, src: 'transfer', ref: inv.id, lines: [{ acc: 'cogs', dr: r2(lc), cr: 0 }, { acc: 'inventory', dr: 0, cr: r2(lc) }] });
      continue;
    }
    const where = locOf(inv);
    const { gross, net: netDoc } = invTotals(inv);
    const f = gross ? netDoc / gross : 1;
    const k = docRate(inv), net = netDoc * k;
    const party = inv.pay === 'cash' ? (inv.cashAcc || 'cash') : inv.party;
    const label = `${INV_TYPES[inv.type]} رقم ${inv.no}${repTag(inv)}`;
    const L = [];
    const add = (a, dr, cr) => { dr = r2(dr); cr = r2(cr); if (dr < 0) { cr -= dr; dr = 0; } if (cr < 0) { dr -= cr; cr = 0; } if (dr || cr) L.push({ acc: a, dr, cr }); };
    let cost = 0;
    for (const l of inv.lines) {
      const s = S(l.item), q = num(l.qty), val = q * num(l.price) * f * k;
      const mv = { item: l.item, date: inv.date, kind: inv.type, label, ref: inv.id, party: inv.party, in: 0, out: 0, price: num(l.price) * k, val, cost: 0 };
      if (inv.type === 'sale' && q > 0) {
        // القطع الموجودة بالمستودع بالمتوسط المرجّح، والناقصة (يلي بتنزّل الكمية تحت الصفر) بسعر الشراء
        const have = s.avg > 0 ? Math.max(0, Math.min(q, s.qty)) : 0, miss = q - have;
        mv.cost = have * s.avg;
        if (miss > 1e-9) { const u = estCost(l.item, val / q, s.avg); mv.cost += miss * u; mv.est = r2(miss); mv.estPrice = u; }
        s.qty -= q; mv.out = q; mvLoc(s, where, -q);
      }
      else if (inv.type === 'sale' || inv.type === 'saleReturn') {
        let c = s.avg;
        if (!(c > 0) && q) { c = estCost(l.item, val / q, 0); mv.est = r2(Math.abs(q)); mv.estPrice = c; }
        mv.cost = q * c;
        if (inv.type === 'sale') { s.qty -= q; mv.out = q; mvLoc(s, where, -q); } else { s.qty += q; mv.in = q; mvLoc(s, where, q); }
      }
      else if (inv.type === 'purchaseReturn') { mv.cost = q * s.avg; s.qty -= q; mv.out = q; mvLoc(s, SHOP, -q); }
      else if (inv.type === 'purchase') {
        const nq = s.qty + q;
        s.avg = (s.qty > 0 && nq > 0) ? (s.qty * s.avg + val) / nq : (q ? val / q : s.avg);
        s.qty = nq; mv.in = q; mv.cost = val; mvLoc(s, SHOP, q);
      }
      if (where !== SHOP) mv.loc = where;
      cost += mv.cost; moves.push(mv);
    }
    if (inv.type === 'sale') { add(party, net, 0); add('sales', 0, net); add('cogs', cost, 0); add('inventory', 0, cost); }
    else if (inv.type === 'saleReturn') { add('sales', net, 0); add(party, 0, net); add('inventory', cost, 0); add('cogs', 0, cost); }
    else if (inv.type === 'purchase') { add('inventory', net, 0); add(party, 0, net); }
    // مرتجع الشراء: الفرق من المبلغين بعد التقريب (كان كل واحد يتقرّب لحاله والقيد يختل بقرش)
    else if (inv.type === 'purchaseReturn') { const n2 = r2(net), c2 = r2(cost); add(party, n2, 0); add('inventory', 0, c2); add('cogs', 0, n2 - c2); }
    E.push({ id: 'inv-' + inv.id, no: inv.no, date: inv.date, desc: label + (inv.party ? ' — ' + accName(inv.party) : '') + fxNote(inv), src: 'invoice', ref: inv.id, lines: L });
  }

  for (const v of db.vouchers) {
    const amt = r2(num(v.amount) * docRate(v));
    const L = v.type === 'receipt'
      ? [{ acc: v.cashAcc, dr: amt, cr: 0 }, { acc: v.acc, dr: 0, cr: amt }]
      : [{ acc: v.acc, dr: amt, cr: 0 }, { acc: v.cashAcc, dr: 0, cr: amt }];
    E.push({ id: 'v-' + v.id, no: v.no, date: v.date, desc: `${v.type === 'receipt' ? 'سند قبض' : 'سند دفع'} رقم ${v.no} — ${accName(v.acc)}${v.note ? ' — ' + v.note : ''}${fxNote(v)}`, src: 'voucher', ref: v.id, lines: L });
  }
  db.entries.forEach(e => E.push({ ...e, src: 'manual' }));
  E.sort((a, b) => a.date.localeCompare(b.date));
  return (_eng = { entries: E, stock, moves });
}
function sums(from, to) {
  const all = !from && !to, E = all ? engine() : null;
  if (all && E.tot) return E.tot;
  const m = {};
  for (const e of engine().entries) {
    if (from && e.date < from) continue;
    if (to && e.date > to) continue;
    for (const l of e.lines) { const x = m[l.acc] || (m[l.acc] = { dr: 0, cr: 0 }); x.dr += l.dr; x.cr += l.cr; }
  }
  if (all) E.tot = m;
  return m;
}
// أرصدة كل الحسابات مع المجموعات (لهلق) — محسوبة مرة وحدة
const rollAll = () => { const E = engine(); return E.ru || (E.ru = rollup(sums())); };
function rollup(m) {
  const out = {};
  const calc = a => {
    if (out[a.id]) return out[a.id];
    const s = { dr: m[a.id]?.dr || 0, cr: m[a.id]?.cr || 0 };
    children(a.id).forEach(c => { const t = calc(c); s.dr += t.dr; s.cr += t.cr; });
    return (out[a.id] = s);
  };
  db.accounts.forEach(calc);
  return out;
}
const natural = (a, s) => { s = s || { dr: 0, cr: 0 }; return DEBIT_NATURE.includes(a.type) ? s.dr - s.cr : s.cr - s.dr; };
const balLabel = (a, b) => (DEBIT_NATURE.includes(a.type) ? (b >= 0 ? 'مدين' : 'دائن') : (b >= 0 ? 'دائن' : 'مدين'));
// رصيد الحساب (الزبون/المورد) — والمجموعة: مجموع يلي تحتها
const partyBal = a => natural(a, isGroup(a) ? rollAll()[a.id] : sums()[a.id]);

/* ------------------------- ديون الزباين (عمر الدين، آخر دفعة، السقف، موعد الدفع) ------------------------- */
// كل الأرقام جاية من نفس القيود: الفاتورة الآجلة بتزيد الدين، وسند القبض والمرتجع بينقّصوه.
// عمر الدين: الدفعات بتسدّ أقدم دين أول (FIFO)، فيلي بيضل هو الأحدث، وأقدم قطعة باقية منه هي «عمر الدين».
const DAY_MS = 864e5;
const daysSince = d => (d ? Math.max(0, Math.round((new Date(today()) - new Date(d)) / DAY_MS)) : null);
const AGE_BUCKETS = [[0, 30, '٠–٣٠ يوم'], [31, 60, '٣١–٦٠ يوم'], [61, 90, '٦١–٩٠ يوم'], [91, Infinity, 'أكثر من ٩٠']];
function debtInfo(a, E) {
  const dr = [];
  let paid = 0, lastPay = '';
  for (const e of (E || engine()).entries) for (const l of e.lines) {
    if (l.acc !== a.id) continue;
    if (l.dr) dr.push({ date: e.date, amt: l.dr });
    if (l.cr) { paid += l.cr; if (e.src === 'voucher' && e.date > lastPay) lastPay = e.date; }
  }
  const bal = r2(dr.reduce((s, x) => s + x.amt, 0) - paid);
  const ages = [0, 0, 0, 0];
  let oldest = '';
  if (bal > 0) {
    let left = paid;
    for (const x of dr) {
      const used = Math.min(left, x.amt), rest = r2(x.amt - used); left -= used;
      if (rest <= 0) continue;
      if (!oldest) oldest = x.date;
      const d = daysSince(x.date); ages[AGE_BUCKETS.findIndex(([lo, hi]) => d >= lo && d <= hi)] += rest;
    }
  }
  return { a, bal, oldest, age: daysSince(oldest), lastPay, ages: ages.map(r2), limit: num(a.limit), promise: a.promise || '' };
}
const debtors = () => { const E = engine(); return customers().map(a => debtInfo(a, E)).filter(d => d.bal > 0); };
const promiseDue = d => !!d.promise && d.promise <= today();
const overLimit = d => d.limit > 0 && d.bal > d.limit;
