'use strict';
/* =====================================================================
   دفتر — برنامج محاسبة بسيط يعمل في المتصفح (PWA)
   - البيانات محفوظة أولاً على الجهاز (IndexedDB، وإذا ما توفّر localStorage)، ومع السحابة بتتزامن (cloud.js)
   - القيود تتولّد تلقائياً من الفواتير والسندات (قيد مزدوج)
   - المخزون بطريقة الجرد المستمر وكلفة المتوسط المرجّح
   ===================================================================== */
const APP_NAME = 'النور للمحاسبة';
const APP_VERSION = '7.67';

/* ------------------------- أدوات عامة ------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => {
  // IDs are opaque and already used by the cloud as record keys. Keep legacy IDs unchanged.
  if (globalThis.crypto && typeof crypto.getRandomValues === 'function') {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
};
// The immutable record ID is the printable reference; the sequential number remains a separate field.
const documentRef = d => d && typeof d.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(d.id) ? d.id : '';
// ALN-016: a sequential number belongs to its existing type/representative series.
// Display only; never change persisted no, rep, id, seq or historical aliases.
const documentSeries = d => d?.stockOnly ? 'محجوب' : d?.rep ? 'مندوب: '+String(d.rep) : 'الإدارة';
const documentDisplayNo = d => d?.stockOnly ? '—' : d?.no == null || d.no === '' ? '—' : String(d.no)+' — '+documentSeries(d);
const documentNumberHistory = d => Array.isArray(d?.previousNos) ? d.previousNos.filter(n => Number.isSafeInteger(n) && n > 0) : [];
const AR_DIG = '٠١٢٣٤٥٦٧٨٩';
const num = v => {
  if (typeof v === 'number') return isFinite(v) ? v : 0; // الأرقام الجاهزة دغري (أسرع بكتير)
  const n = parseFloat(String(v ?? '').replace(/[٠-٩]/g, d => AR_DIG.indexOf(d)).replace(/٫/g, '.').replace(/[,،\s]/g, ''));
  return isFinite(n) ? n : 0;
};
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const fmt = n => { const x = r2(n || 0); return (x === 0 ? 0 : x).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
  if (window.__tabInactive) { toast('📑 البرنامج مفتوح في مكان آخر — هذه الشاشة متوقفة', 1); return Promise.resolve(false); }
  // الاشتراك خلص: البرنامج للقراءة بس — ما منحفظ شي (والسيرفر كمان بيرفض)
  if (readOnly()) { if (typeof booted !== 'undefined' && booted) expiredStop(); return Promise.resolve(false); }
  lastSaveAt = Date.now();
  _eng = null; _acc = null;
  let written;
  try {
    const j = JSON.stringify(db);
    if (window.Store) written = Store.write(j);
    else { localStorage.setItem(KEY, j); written = Promise.resolve(true); }
  } catch (e) { toast('تعذّر الحفظ: مساحة التخزين ممتلئة', 1); written = Promise.resolve(false); }
  $('#coName').textContent = db.settings.company;
  const tracked = !window.Cloud || Cloud.track() !== false;
  return Promise.resolve(written).then(ok => ok === true && tracked, () => false);
}
// Financial documents: do not announce success or discard a draft until local storage confirms.
function canSaveDocument() {
  if (window.__savingDocument || window.__tabInactive) return false;
  if (window.Cloud && Cloud.info().verifiedRestorePending) { toast('أكمل طلب الاستعادة المعلق من الإعدادات قبل حفظ مستند جديد',1); return false; }
  if (readOnly()) { expiredStop(); return false; }
  return true;
}
async function saveConfirmed() {
  if (window.__savingDocument) return false;
  window.__savingDocument = true;
  const before = e => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', before);
  try {
    if (await save()) return true;
    // The operation is already in memory. Retry the SAME state, never create a second document.
    return await new Promise(resolve => {
      const d = document.createElement('dialog');
      d.style.cssText = 'max-width:440px;padding:24px;text-align:center';
      d.innerHTML = '<h3>⚠️ لم يكتمل حفظ العملية</h3><p>البيانات ما زالت في ذاكرة هذا الجهاز. لا تغلق البرنامج ولا تمسح بيانات المتصفح. أعد المحاولة أو نزّل نسخة إنقاذ.</p><div class="acts"><button type="button" class="btn pri" data-retry>إعادة الحفظ</button><button type="button" class="btn" data-export>تنزيل نسخة إنقاذ</button></div><p data-status></p>';
      document.body.appendChild(d); d.showModal();
      d.addEventListener('cancel', e => e.preventDefault());
      const b = d.querySelector('[data-retry]');
      b.onclick = async () => {
        b.disabled = true;
        if (await save()) { d.close(); d.remove(); resolve(true); return; }
        d.querySelector('[data-status]').textContent = 'لم ينجح الحفظ. احتفظ بنسخة الإنقاذ قبل أي إجراء.';
        b.disabled = false;
      };
      d.querySelector('[data-export]').onclick = () => {
        const a = document.createElement('a');
        const url = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], {type:'application/json'}));
        a.href = url; a.download = 'alnoor-recovery-' + Date.now() + '.json';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
    });
  } finally { window.__savingDocument = false; window.removeEventListener('beforeunload', before); }
}
const nextNo = k => (db.seq[k] = (db.seq[k] || 0) + 1);
// رقم مستند جديد: المحجوز من السيرفر (ما بيتكرر بين الأجهزة)، وإذا ما في (بلا نت) رقم محلي معلّم (nl) بيتصلّح إذا تكرر
const linkedCloud = () => !!(window.Cloud && Cloud.info().linked);
function newNo(k) {
  const n = window.Cloud && Cloud.take ? Cloud.take(k) : 0;
  if (n) { db.seq[k] = Math.max(num(db.seq[k]), n); return { no: n }; }
  const o = { no: nextNo(k) };
  if (linkedCloud()) { o.nl = 1; setTimeout(() => Cloud.reserve(k), 300); }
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
const postable = () => db.accounts.filter(a => !isGroup(a)).sort(byCode);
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
  const p = acc('customers'); if (!p) return null;
  a = { id: 'walkin', code: nextCode(p), name: WALKIN_NAME, type: p.type, parent: 'customers', group: false, walkin: true, phone: '', address: '', notes: 'زبون البيع المباشر — نقدي دائماً', aliases: [] };
  db.accounts.push(a); save();
  return a;
}
function treeOrder() { const out = []; const walk = (p, d) => children(p).forEach(a => { out.push({ a, d }); walk(a.id, d + 1); }); walk(null, 0); return out; }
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

/* ------------------------- محرك الترحيل -------------------------
   يبني كل القيود من: بضاعة أول المدة + الفواتير + السندات + القيود اليدوية
   ويحسب أرصدة المواد وكلفتها بالمتوسط المرجّح                         */
const invTotals = inv => {
  const gross = r2(inv.lines.reduce((s, l) => s + num(l.qty) * num(l.price), 0));
  const disc = r2(num(inv.discount)), add = r2(num(inv.addition));
  return { gross, disc, add, net: r2(gross - disc + add) };
};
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
// ALN-017: alert on real negative quantities, not on inferred missing purchases.
// Keep the ledger unchanged: these helpers are read-only and preserve offline sales.
function stockShortages(stock, items) {
  const result=[];
  for(const it of items) {
    const s=stock[it.id]; if(!s) continue;
    const total=r2(num(s.qty));
    const locations=Object.entries(s.loc||{}).filter(([,q])=>r2(num(q))<0)
      .map(([location,q])=>({location,qty:r2(num(q))}));
    if(total<0 || locations.length) result.push({id:it.id,name:it.name,total,locations});
  }
  return result;
}
function saleStockWarnings(stock, items, lines, previous, location) {
  const needs=new Map(), prior=new Map(), byId=new Map(items.map(it=>[it.id,it]));
  for(const l of lines||[]) if(l.item && num(l.qty)>0) needs.set(l.item,(needs.get(l.item)||0)+num(l.qty));
  for(const l of previous||[]) if(l.item && num(l.qty)>0) prior.set(l.item,(prior.get(l.item)||0)+num(l.qty));
  const result=[];
  for(const [id,qty] of needs) {
    const it=byId.get(id);if(!it) continue;
    const before=r2(num(stock[id]?.loc?.[location]));
    const after=r2(before+(prior.get(id)||0)-qty);
    if(after<0 && after<before) result.push({id,name:it.name,before,after,shortage:-after});
  }
  return result;
}

// Versioned cost snapshots are explicit, not a bulk migration. The old algorithm remains
// authoritative for every document without a matching, valid snapshot.
function costPostingKey(inv) {
  return JSON.stringify([inv.id,inv.type,inv.date,num(inv.created),inv.party||'',inv.pay||'',inv.cashAcc||'',
    inv.rep||'',inv.cur||'base',num(inv.rate),num(inv.discount),num(inv.addition),!!inv.early,
    inv.returnOf||'',inv.lines.map(l=>[l.item,num(l.qty),num(l.price)])]);
}
function validCostPosting(inv) {
  const p = inv && inv.costPosting;
  if (!p || p.version !== 1 || !['sale','saleReturn','purchaseReturn'].includes(inv.type) || !Array.isArray(inv.lines)) return null;
  if (p.key !== costPostingKey(inv) || !Array.isArray(p.costs) || p.costs.length !== inv.lines.length) return null;
  return p.costs.every(c=>typeof c==='number' && Number.isFinite(c) && c>=0) ? p : null;
}
// Simulate a proposed document in its proper chronological position without changing stored data.
function previewInvoiceMoves(inv) {
  const old = db.invoices, cached = _eng;
  try {
    db.invoices = old.filter(x=>x.id!==inv.id).concat(inv); _eng = null;
    return engine().moves.filter(m=>m.ref===inv.id);
  } finally { db.invoices=old; _eng=cached; }
}
function createSaleCostPosting(inv) {
  if (inv.type !== 'sale' || !inv.id || inv.lines.some(l=>num(l.qty)<=0)) return null;
  const moves = previewInvoiceMoves({...inv,costPosting:undefined});
  // Estimated or unknown cost must never be labelled a confirmed, frozen actual cost.
  if (moves.length!==inv.lines.length || moves.some(m=>m.est || !Number.isFinite(m.cost) || m.cost<0)) return null;
  return {version:1,key:costPostingKey(inv),costs:moves.map(m=>m.cost)};
}
function createLinkedReturnPosting(inv) {
  const purchase=inv.type==='purchaseReturn';
  if (!['saleReturn','purchaseReturn'].includes(inv.type) || !inv.returnOf) throw new Error('اختر الفاتورة الأصلية');
  const source=db.invoices.find(x=>x.id===inv.returnOf && x.type===(purchase?'purchase':'sale'));
  if (!source || source.date>inv.date || (source.date===inv.date && num(source.created)>num(inv.created))) throw new Error('الفاتورة الأصلية غير موجودة أو أحدث من المرتجع');
  if ((source.party||'')!==(inv.party||'')) throw new Error('طرف المرتجع يجب أن يطابق الفاتورة الأصلية');
  const origin=engine().moves.filter(m=>m.ref===source.id && m.kind===source.type);
  if (!origin.length || origin.some(m=>m.est || !Number.isFinite(m.cost) || m.cost<0)) throw new Error('كلفة الفاتورة الأصلية غير مؤكدة — تحقّق منها قبل ربط المرتجع');
  const amounts=new Map(), returned=new Map();
  for (const m of origin) {
    const a=amounts.get(m.item)||{qty:0,cost:0};
    a.qty+=num(purchase?m.in:m.out); a.cost+=m.cost; amounts.set(m.item,a);
  }
  for(const d of db.invoices) {
    if(d.id===inv.id || d.type!==inv.type || d.returnOf!==source.id) continue;
    for(const l of d.lines) returned.set(l.item,(returned.get(l.item)||0)+num(l.qty));
  }
  const costs=inv.lines.map(l=>{
    const a=amounts.get(l.item), q=num(l.qty), used=returned.get(l.item)||0;
    if(!a || !(q>0) || used+q>a.qty+1e-8) throw new Error('كمية المرتجع تتجاوز الكمية الأصلية المتبقية: '+(db.items.find(x=>x.id===l.item)?.name||l.item));
    returned.set(l.item,used+q); return q*a.cost/a.qty;
  });
  if(purchase) {
    // Perpetual weighted average: remove stock at its carrying cost, not the historic
    // supplier price. The difference between supplier credit and carrying value
    // follows the existing purchase-return COGS treatment.
    const ms=previewInvoiceMoves({...inv,costPosting:undefined,_checkPurchaseReturn:true});
    if(ms.length!==inv.lines.length || ms.some(m=>m.insufficientStock || !Number.isFinite(m.cost) || m.cost<=0))
      throw new Error('لا يوجد مخزون كافٍ بتكلفة مؤكدة في تاريخ مرتجع الشراء');
    return {version:1,key:costPostingKey(inv),costs:ms.map(m=>m.cost)};
  }
  return {version:1,key:costPostingKey(inv),costs};
}
// Realized FX is opt-in and explicitly allocated to a single foreign-currency invoice.
// Legacy receipts and payments keep their existing journal entries.
function validFxSettlement(v) {
  const x=v?.fxSettlement;
  return x && x.version===1 && typeof x.invoiceId==='string' && v.cur==='fx' &&
    x.amount===num(v.amount) && x.rate===docRate(v) && x.rate>0 &&
    x.acc===v.acc && x.cashAcc===v.cashAcc && x.type===v.type && x.date===v.date &&
    ['receipt','payment'].includes(v.type) && Number.isFinite(x.appliedBase) && x.appliedBase>=0 &&
    Number.isFinite(x.sourceRate) && x.sourceRate>0 ? x : null;
}
const voucherAppliedBase = v => validFxSettlement(v)?.appliedBase ?? num(v.amount)*docRate(v);
const voucherInvoiceId = v => validFxSettlement(v)?.invoiceId || v.inv || '';
function makeFxSettlement(v,sourceId) {
  const d=db.invoices.find(x=>x.id===sourceId);
  if (!d || d.cur!=='fx' || d.pay!=='credit' || d.party!==v.acc || d.date>v.date ||
      !['sale','purchase'].includes(d.type) || v.type!==(d.type==='sale'?'receipt':'payment') ||
      v.cur!=='fx' || v.acc===v.cashAcc || !(docRate(d)>0) || !(docRate(v)>0) || !(num(v.amount)>0))
    throw new Error('السند يجب أن يطابق طرف الفاتورة الآجلة وعملتها ونوعها وتاريخها');
  // Unallocated payments cannot safely be assumed to belong to another invoice.
  if(db.vouchers.some(x=>x.id!==v.id && x.acc===d.party && x.type===v.type &&
      num(x.amount)>0 && !voucherInvoiceId(x)))
    throw new Error('توجد دفعات غير مرتبطة لهذا الحساب؛ راجع توزيعها قبل تسوية الصرف');
  let paid=0,base=0;
  for(const x of db.vouchers) {
    if(x.id===v.id || voucherInvoiceId(x)!==sourceId) continue;
    const fx=validFxSettlement(x);
    if(!fx && (x.cur!=='fx' || docRate(x)!==docRate(d) || x.acc!==d.party || x.type!==v.type))
      throw new Error('توجد دفعات سابقة بعملة أو سعر مختلف؛ يلزم تسوية يدوية');
    paid+=num(x.amount); base+=r2(voucherAppliedBase(x));
  }
  const remaining=r2(invTotals(d).net-paid), remainingBase=r2(r2(invTotals(d).net*docRate(d))-r2(base));
  if(num(v.amount)>remaining+1e-8 || remainingBase<0) throw new Error('المبلغ يتجاوز المتبقي من الفاتورة الأصلية');
  const appliedBase=Math.min(remainingBase, num(v.amount)>=remaining-1e-8 ? remainingBase : r2(num(v.amount)*docRate(d)));
  return {version:1,invoiceId:d.id,amount:num(v.amount),rate:docRate(v),sourceRate:docRate(d),appliedBase,acc:v.acc,cashAcc:v.cashAcc,type:v.type,date:v.date};
}
function ensureFxAccounts() {
  const defs=[['fxGain','أرباح فروقات الصرف','revenue'],['fxLoss','خسائر فروقات الصرف','expenses']];
  for(const [id,name,parent] of defs) {
    const p=acc(parent),existing=acc(id);
    if(!p || (existing && (existing.parent!==parent || existing.type!==p.type || isGroup(existing))))
      throw new Error('دليل حسابات فروقات الصرف غير صالح');
  }
  for(const [id,name,parent] of defs) if(!acc(id)) {
    const p=acc(parent);
    db.accounts.push({id,code:nextCode(p),name,type:p.type,parent,group:false,sys:true});
    _acc=null;
  }
}
// Read-only prospective checks. Do not repair or rewrite historical postings.
function frozenInventoryIssues(candidate) {
  const prior=db, cached=_eng, accountsCached=_acc, issues=new Map();
  try {
    db=candidate; _eng=null; _acc=null;
    engine(issues);
    return issues;
  } finally { db=prior; _eng=cached; _acc=accountsCached; }
}
function checkFrozenInventoryChange(candidate) {
  if(!db.invoices.some(validCostPosting) && !candidate.invoices.some(validCostPosting)) return;
  const before=frozenInventoryIssues(db), after=frozenInventoryIssues(candidate);
  for(const [key,value] of after)
    if(!before.has(key) || value<before.get(key)-1e-8)
      throw new Error('التعديل يجعل تكلفة المخزون سالبة بعد ترحيل مثبت؛ استخدم تسوية محاسبية مراجعة');
}
function itemAccountingChange(it, patch) {
  const keys=['openQty','openCost','buyPrice','sellPrice'];
  if(!keys.some(k=>patch[k]!==undefined && num(patch[k])!==num(it[k]))) return false;
  const candidate={...db,items:db.items.map(x=>x.id===it.id?{...x,...patch}:x)};
  checkFrozenInventoryChange(candidate);
  const snapshot=d=>{
    const prior=db,cached=_eng,accountsCached=_acc;
    try {
      db=d;_eng=null;_acc=null;
      return engine().moves.filter(m=>m.item===it.id && m.kind==='sale').map(m=>({ref:m.ref,cost:m.cost,est:!!m.est}));
    } finally {db=prior;_eng=cached;_acc=accountsCached;}
  };
  const before=snapshot(db),after=snapshot(candidate);
  return before.some((m,i)=>m.est && Math.abs(m.cost-(after[i]?.cost??NaN))>1e-8);
}
// ALN-020: preserve the existing chronological keys, and resolve exact ties
// identically on every device. A linked return follows its source within a tie.
function stockDocOrder(documents) {
  const timeOrder=(a,b)=>String(a.date).localeCompare(String(b.date)) || (b.early?1:0)-(a.early?1:0) || (a.created||0)-(b.created||0);
  const key=d=>(d._tr?'t:':'i:')+String(d.id||'');
  const compareKey=(a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0;
  const sorted=documents.slice().sort((a,b)=>timeOrder(a,b)||compareKey(a,b));
  const result=[];
  for(let start=0;start<sorted.length;) {
    let end=start+1;
    while(end<sorted.length && timeOrder(sorted[start],sorted[end])===0) end++;
    if(end===start+1) {result.push(sorted[start]);start=end;continue;}
    const group=sorted.slice(start,end), sources=new Map(group.filter(d=>!d._tr).map(d=>[d.id,d]));
    const emitted=new Set(), visiting=new Set();
    function visit(d) {
      if(emitted.has(d)||visiting.has(d)) return;
      visiting.add(d);
      if(!d._tr && d.returnOf && sources.has(d.returnOf)) visit(sources.get(d.returnOf));
      visiting.delete(d);emitted.add(d);result.push(d);
    }
    group.forEach(visit);start=end;
  }
  return result;
}
function engine(audit = null) {
  if (_eng && !audit) return _eng;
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
  const docs = stockDocOrder([...db.invoices, ...(db.transfers || []).filter(t => t && Array.isArray(t.lines) && t.from && t.to).map(t => ({ ...t, _tr: 1 }))]);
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
    const posting = validCostPosting(inv);
    let lineIndex = -1;
    for (const l of inv.lines) {
      lineIndex++;
      const s = S(l.item), q = num(l.qty), val = q * num(l.price) * f * k;
      const beforeQty=s.qty, beforeAvg=s.avg;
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
      else if (inv.type === 'purchaseReturn') {
        if(inv._checkPurchaseReturn) mv.insufficientStock=q>Math.min(s.qty,s.loc[SHOP]||0)+1e-8 || !(s.avg>0);
        mv.cost = q * s.avg; s.qty -= q; mv.out = q; mvLoc(s, SHOP, -q);
      }
      else if (inv.type === 'purchase') {
        const nq = s.qty + q;
        s.avg = (s.qty > 0 && nq > 0) ? (s.qty * s.avg + val) / nq : (q ? val / q : s.avg);
        s.qty = nq; mv.in = q; mv.cost = val; mvLoc(s, SHOP, q);
      }
      if (posting) {
        mv.cost=posting.costs[lineIndex]; delete mv.est; delete mv.estPrice; mv.frozenCost=true;
        // Reconcile remaining inventory value with the posted movement when stock is positive.
        // Do not change quantities or any earlier movement.
        if (s.qty>1e-9) {
          if (['sale','purchaseReturn'].includes(inv.type) && beforeQty>0) s.avg=(beforeQty*beforeAvg-mv.cost)/s.qty;
          if (inv.type==='saleReturn') s.avg=(Math.max(0,beforeQty)*beforeAvg+mv.cost)/s.qty;
        }
      }
      if (audit && posting && s.qty>1e-9 && s.avg< -1e-8)
        audit.set(JSON.stringify([inv.id,l.item,lineIndex]),s.avg);
      if (where !== SHOP) mv.loc = where;
      cost += mv.cost; moves.push(mv);
    }
    if (inv.type === 'sale') { add(party, net, 0); add('sales', 0, net); add('cogs', cost, 0); add('inventory', 0, cost); }
    else if (inv.type === 'saleReturn') { add('sales', net, 0); add(party, 0, net); add('inventory', cost, 0); add('cogs', 0, cost); }
    else if (inv.type === 'purchase') { add('inventory', net, 0); add(party, 0, net); }
    else if (inv.type === 'purchaseReturn') { add(party, net, 0); add('inventory', 0, cost); add('cogs', 0, net - cost); }
    E.push({ id: 'inv-' + inv.id, no: inv.no, date: inv.date, desc: label + (inv.party ? ' — ' + accName(inv.party) : '') + fxNote(inv), src: 'invoice', ref: inv.id, lines: L });
  }

  for (const v of db.vouchers) {
    const amt = r2(num(v.amount) * docRate(v));
    const L = v.type === 'receipt'
      ? [{ acc: v.cashAcc, dr: amt, cr: 0 }, { acc: v.acc, dr: 0, cr: amt }]
      : [{ acc: v.acc, dr: amt, cr: 0 }, { acc: v.cashAcc, dr: 0, cr: amt }];
    const fx=validFxSettlement(v);
    if(fx) {
      // Cash is valued at the settlement rate; the receivable/payable at carrying value.
      const partyLine=L.find(x=>x.acc===v.acc);
      if(v.type==='receipt') partyLine.cr=fx.appliedBase; else partyLine.dr=fx.appliedBase;
      const diff=r2((amt-fx.appliedBase)*(v.type==='receipt'?1:-1));
      if(diff>0) L.push({acc:'fxGain',dr:0,cr:diff});
      if(diff<0) L.push({acc:'fxLoss',dr:-diff,cr:0});
    }
    E.push({ id: 'v-' + v.id, no: v.no, date: v.date, desc: `${v.type === 'receipt' ? 'سند قبض' : 'سند دفع'} رقم ${v.no} — ${accName(v.acc)}${v.note ? ' — ' + v.note : ''}${fxNote(v)}`, src: 'voucher', ref: v.id, lines: L });
  }
  db.entries.forEach(e => E.push({ ...e, src: 'manual' }));
  E.sort((a, b) => a.date.localeCompare(b.date));
  return (_eng = { entries: E, stock, moves });
}
// ALN-029: derive inventory carrying value from independently replayed
// material movements, not quantity times the operational moving average.
// Allocate each posting's rounding to its items; never absorb manual journal
// adjustments or conceal an unresolved physical valuation discrepancy.
function inventoryBookReview(e=engine()) {
  const groups=new Map(), byItem=Object.create(null);
  const direction={open:1,purchase:1,saleReturn:1,sale:-1,purchaseReturn:-1,loss:-1};
  const problems=[];
  for(const m of e.moves) {
    if(m.kind==='transfer')continue;
    const sign=direction[m.kind];
    const key=m.kind==='open'?'open':m.kind==='loss'?'t:'+m.tref:'i:'+m.ref;
    if(!sign||!m.item||!Number.isFinite(m.cost)||(m.kind!=='open'&&!(m.ref||m.tref))) {
      problems.push('حركة مخزون غير صالحة للتقييم');continue;
    }
    if(!groups.has(key))groups.set(key,{sign,costs:new Map()});
    const g=groups.get(key);
    if(g.sign!==sign){problems.push('حركات متعارضة في مستند واحد: '+key);continue;}
    g.costs.set(m.item,(g.costs.get(m.item)||0)+m.cost);
  }
  for(const g of groups.values()){
    let running=0,previous=0;
    for(const [id,cost] of [...g.costs.entries()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)){
      running+=cost;
      const rounded=Math.round(r2(running)*100);
      byItem[id]=(byItem[id]||0)+g.sign*(rounded-previous);
      previous=rounded;
    }
  }
  for(const id of Object.keys(byItem))byItem[id]/=100;
  const total=r2(Object.values(byItem).reduce((a,v)=>a+v,0));
  const ledger=r2(e.entries.flatMap(x=>x.lines).filter(l=>l.acc==='inventory').reduce((a,l)=>a+l.dr-l.cr,0));
  const differences=[];
  for(const id of new Set([...Object.keys(e.stock),...Object.keys(byItem)])){
    const s=e.stock[id]||{qty:0,avg:0},value=byItem[id]||0,averageValue=r2(s.qty*s.avg);
    const difference=r2(value-averageValue);
    if(Math.abs(difference)>=0.01)differences.push({id,qty:s.qty,value,averageValue,difference});
  }
  return {byItem,total,ledger,unallocated:r2(ledger-total),differences,problems};
}
// A read-only archive of the ledger as calculated at a selected cutoff.
// It is NOT a restore file or an automatic period close, and never modifies db.
function periodLedgerSnapshot(through) {
  if(typeof through!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(through) || !Number.isFinite(Date.parse(through+'T00:00:00Z'))
      || new Date(through+'T00:00:00Z').toISOString().slice(0,10)!==through
      || through>today() || through<db.settings.startDate)
    throw new Error('تاريخ الفترة غير صالح');
  if(db.__salesProjection || isSeller()) throw new Error('يلزم دفتر المدير الكامل');
  const current=db, cached=_eng, accountsCached=_acc;
  try {
    const historical=clone(current);
    for(const k of ['invoices','vouchers','entries','transfers']) {
      if((historical[k]||[]).some(d=>!d.date || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)))
        throw new Error('يوجد مستند بتاريخ غير صالح في '+k);
      historical[k]=(historical[k]||[]).filter(d=>d.date<=through);
    }
    db=historical;_eng=null;_acc=null;
    const E=engine(), totals=sums(null,through), known=new Set(db.accounts.map(a=>a.id));
    const entries=E.entries.filter(e=>e.date<=through);
    const issues=[];
    for(const e of entries) {
      if(e.lines.some(l=>!known.has(l.acc)||!Number.isFinite(l.dr)||!Number.isFinite(l.cr))) issues.push('قيد غير صالح: '+e.id);
      if(Math.abs(e.lines.reduce((a,l)=>a+l.dr-l.cr,0))>0.005) issues.push('قيد غير متوازن: '+e.id);
    }
    const balance=db.accounts.filter(a=>!isGroup(a)).map(a=>({id:a.id,code:a.code,name:a.name,type:a.type,dr:r2(totals[a.id]?.dr||0),cr:r2(totals[a.id]?.cr||0),balance:r2(natural(a,totals[a.id]))}));
    const estimated=E.moves.filter(m=>m.est).map(m=>({item:m.item,ref:m.ref,date:m.date,qty:m.est,unitCost:m.estPrice}));
    // Diagnostic only: a balanced journal does not prove stock valuation reconciles.
    // The per-posting tolerance allows accumulated cent rounding; the raw difference is always exported.
    const inventoryLines=entries.flatMap(e=>e.lines).filter(l=>l.acc==='inventory');
    const stockItems=new Set(db.items.map(i=>i.id));
    let stockValue=0;
    for(const [id,s] of Object.entries(E.stock)) {
      if(!stockItems.has(id)) issues.push('مادة مفقودة من الدليل: '+id);
      if(!Number.isFinite(s.qty)||!Number.isFinite(s.avg)) { issues.push('قيمة مخزون غير صالحة: '+id); continue; }
      if(s.qty < -1e-8) issues.push('كمية مخزون سالبة: '+id);
      if(s.qty > 1e-8 && s.avg < -1e-8) issues.push('تكلفة مخزون سالبة: '+id);
      stockValue+=s.qty*s.avg;
      for(const [loc,qty] of Object.entries(s.loc||{}))
        if(!Number.isFinite(qty)||qty < -0.005) issues.push('كمية موقع سالبة أو غير صالحة: '+id+' / '+loc);
    }
    const ledgerValue=r2((totals.inventory?.dr||0)-(totals.inventory?.cr||0));
    const difference=r2(ledgerValue-stockValue), roundingTolerance=r2(Math.max(0.01,inventoryLines.length*0.005+0.005));
    if(!Number.isFinite(stockValue)||!Number.isFinite(ledgerValue)||Math.abs(difference)>roundingTolerance)
      issues.push('فرق بين حساب المخزون وقيمة المواد: '+difference);
    const inventoryReview={ledgerValue,stockValue:r2(stockValue),difference,roundingTolerance};

    return clone({format:'alnoor-period-ledger-v1',through,createdAt:new Date().toISOString(),appVersion:APP_VERSION,
      company:db.settings.company,currency:db.settings.currency,accounts:db.accounts,entries,stock:E.stock,moves:E.moves,balance,estimated,issues,inventoryReview,
      counts:{invoices:db.invoices.length,vouchers:db.vouchers.length,entries:db.entries.length,transfers:db.transfers.length}});
  } finally {db=current;_eng=cached;_acc=accountsCached;}
}
// Compare a previously downloaded review archive with a fresh calculation.
 // Not an authentication mechanism, restore operation or formal period close.
// Read-only preliminary audit. Never authorizes a financial close.
function periodCloseReadiness(through, cloudInfo, online) {
  const snapshot=periodLedgerSnapshot(through), blockers=[];
  if(!cloudInfo?.owner||!cloudInfo?.linked||!online)blockers.push('يلزم اتصال مدير الشركة بالسحابة');
  if(cloudInfo?.pending||cloudInfo?.busy||cloudInfo?.reviewPending||cloudInfo?.recoveryPending)blockers.push('عمليات محلية أو مراجعات لم تكتمل');
  if(snapshot.issues.length)blockers.push('مشكلات تدقيق: '+snapshot.issues.length);
  if(snapshot.estimated.length)blockers.push('حركات بتكلفة تقديرية: '+snapshot.estimated.length);
  return {through,localChecksPassed:blockers.length===0,canClose:false,blockers,
    affected:[...new Set(snapshot.estimated.map(m=>m.ref).filter(Boolean))].sort(),
    estimated:snapshot.estimated,issues:snapshot.issues,inventoryReview:snapshot.inventoryReview,
    counts:snapshot.counts,notice:'تدقيق أولي فقط؛ الإقفال النهائي غير مفعّل حتى حماية كل المدخلات التاريخية والتأكد من الأجهزة الأخرى.'};
}
// ALN-027: build a read-only proposal for a separately authorized historical
// cost migration. Never treat a guessed cost as an actual posted cost.
function historicalCostReview(through) {
  const snapshot=periodLedgerSnapshot(through);
  const old=db,cached=_eng,accCached=_acc;
  try {
    const source=clone(db), moves=engine().moves;
    const byId=new Map();
    for(const m of moves)if(m.ref){if(!byId.has(m.ref))byId.set(m.ref,[]);byId.get(m.ref).push(m);}
    const candidates=[],blocked=[],already=[];
    for(const d of source.invoices.filter(d=>d.date<=through&&['sale','saleReturn','purchaseReturn'].includes(d.type))){
      if(validCostPosting(d)){already.push(d.id);continue;}
      if(d.costPosting||d.returnOf||d.type!=='sale'||source.invoices.some(x=>x.returnOf===d.id)||source.vouchers.some(v=>validFxSettlement(v)?.invoiceId===d.id)){
        blocked.push({id:d.id,reason:'مستند خاص أو مرتبط يحتاج مراجعة منفصلة'});continue;
      }
      const m=(byId.get(d.id)||[]).filter(x=>x.kind===d.type);
      if(!d.lines.length||m.length!==d.lines.length||m.some((x,i)=>x.item!==d.lines[i].item||x.est||!(num(d.lines[i].qty)>0)||!Number.isFinite(x.cost)||x.cost<0)){
        blocked.push({id:d.id,reason:'تكلفة تقديرية أو غير مؤكدة'});continue;
      }
      candidates.push({id:d.id,date:d.date,posting:{version:1,key:costPostingKey(d),costs:m.map(x=>x.cost)}});
    }
    const proposed=clone(source),postings=new Map(candidates.map(x=>[x.id,x.posting]));
    for(const d of proposed.invoices)if(postings.has(d.id))d.costPosting=postings.get(d.id);
    // Compare every financial journal line, stock valuation, and movement.
    // The marker frozenCost is informational; everything financial must match.
    const normalized=d=>{
      db=d;_eng=null;_acc=null;
      const e=engine();
      return {entries:e.entries.map(x=>({id:x.id,date:x.date,lines:x.lines})),stock:e.stock,
        moves:e.moves.map(({frozenCost,...m})=>m)};
    };
    const before=normalized(source),after=normalized(proposed);
    const equal=(a,b)=>{
      if(typeof a==='number'&&typeof b==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8;
      if(a===b)return true;
      if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
      const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
      return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&equal(a[k],b[k]));
    };
    const differences=['entries','stock','moves'].filter(k=>!equal(before[k],after[k]));
    return {through,candidates,blocked,already,issues:snapshot.issues,estimated:snapshot.estimated,differences,
      financiallyEquivalent:differences.length===0,canApply:false,
      notice:'مقترح للقراءة فقط. لا تُثبّت تكلفة تاريخية تلقائياً ولا تُعدّ التكلفة التقديرية مؤكدة.'};
  }finally{db=old;_eng=cached;_acc=accCached;}
}
function comparePeriodArchive(previous) {
  const arrays=['accounts','entries','moves','balance','estimated','issues'];
  if(!previous || previous.format!=='alnoor-period-ledger-v1' ||
     !arrays.every(k=>Array.isArray(previous[k])) ||
     !previous.stock || typeof previous.stock!=='object' || Array.isArray(previous.stock) ||
     !previous.counts || typeof previous.counts!=='object' || Array.isArray(previous.counts) ||
     typeof previous.company!=='string' || typeof previous.currency!=='string')
    throw new Error('اختر ملف أرشيف فترة محاسبية صالحاً، وليس نسخة استعادة');
  const current=periodLedgerSnapshot(previous.through);
  if(previous.company!==current.company || previous.currency!==current.currency)
    throw new Error('اسم المنشأة أو العملة لا يطابق الأرشيف؛ تحقق من الملف');
  // Object property order and top-level record order are not accounting differences.
  // Keep nested arrays ordered, except for journal lines which are unordered postings.
  const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==='object'?
    Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
  const encode=x=>JSON.stringify(canonical(x));
  const unordered=xs=>xs.map(encode).sort();
  const normalized=(key,x)=>{
    if(key==='entries') return unordered(x.map(e=>{
      if(!e || !Array.isArray(e.lines)) throw new Error('قيد غير صالح في ملف الأرشيف');
      return {...e,lines:unordered(e.lines)};
    }));
    return Array.isArray(x)?unordered(x):canonical(x);
  };
  const labels={accounts:'دليل الحسابات',entries:'القيود',moves:'حركات المخزون',balance:'الأرصدة',
    stock:'المخزون',estimated:'التكاليف التقديرية',issues:'مشكلات التدقيق',counts:'عدد المستندات',inventoryReview:'مطابقة قيمة المخزون'};
  // Older exports lack inventoryReview; core fields can still be compared.
  const keys=[...arrays,'stock','counts',...(previous.inventoryReview?['inventoryReview']:[])];
  const differences=keys.filter(k=>JSON.stringify(normalized(k,previous[k]))!==JSON.stringify(normalized(k,current[k])));
  return {through:current.through,match:!differences.length,differences:differences.map(k=>labels[k]),
    comparedFields:keys.length,currentIssueCount:current.issues.length,currentEstimateCount:current.estimated.length};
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
