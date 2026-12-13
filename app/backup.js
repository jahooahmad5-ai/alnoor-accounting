'use strict';
// دفتر — النسخ الاحتياطية: يدوية، أوتوماتيكية على الموبايل، ويومية على السحابة
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- نسخة احتياطية (للدرايف) ------------------------- */
const BK_KEY = 'daftar_last_backup';
// آخر نسخة برّا الموبايل: يا ملف نزّلته/شاركته، يا نسخة السحابة اليومية
// نسخة «برا السحابة» (تنزيل أو مشاركة لدرايف/واتساب/إيميل) — لحالها: إذا صار شي لحساب السحابة نفسه، هي بتنقذك
const extBackup = () => { try { return +localStorage.getItem(BK_KEY) || 0; } catch (e) { return 0; } };
const EXT_EVERY = 7 * 864e5; // التذكير بنسخة برا السحابة: كل أسبوع
const lastBackup = () => { let t = 0; try { t = +localStorage.getItem(BK_KEY) || 0; } catch (e) { /* */ } return Math.max(t, (window.Cloud && Cloud.info().owner && Cloud.info().bakAt) || 0); };
const loadXlsx = () => window.XLSX ? Promise.resolve() : new Promise((ok, bad) => {
  const sc = document.createElement('script'); const asset=window.__alnoorAssets?.xlsx; sc.src=asset?.src||'lib/xlsx.full.min.js'; if(asset?.integrity){sc.integrity=asset.integrity;sc.crossOrigin='anonymous';} sc.onload = ok; sc.onerror = () => bad(new Error('ما قدر يحمّل مكتبة Excel')); document.head.appendChild(sc);
});
// كروم عالموبايل بيرفض يشارك ملفات .json و .xlsx («Permission denied») — فمنشارك أنواع مسموحة:
// النسخة الكاملة كـ .txt (منها بترجّع كل شي) + جداول CSV بتنفتح بالإكسل وGoogle Sheets
const toCsv = rows => {
  if (!rows.length) return '\ufeff';
  // Protect spreadsheets from executing customer/item text as a formula.
  // Keep actual numeric amounts numeric (including negative balances).
  const cols = Object.keys(rows[0]), q = v => {
    let t = String(v ?? '');
    if (typeof v === 'string' && (/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(t) || /^[\t\r\n]/.test(t))) t = "'" + t;
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  return '\ufeff' + [cols.map(q).join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\r\n');
};
function backupData() {
  const R = rollAll(), st = engine().stock, bal = a => r2(natural(a, R[a.id]));
  const partyRows = list => list.map(a => ({ 'الرمز': a.code, 'الاسم': a.name, 'الهاتف': a.phone || '', 'العنوان': a.address || '', 'الرصيد': bal(a) }));
  const items = [...db.items].sort(byCode).map(it => ({ 'الرمز': it.code || '', 'اسم المادة': it.name, 'الباركود': it.barcode || '', 'الوحدة': it.unit || '', 'المجموعة': it.group || '', 'سعر الشراء': num(it.buyPrice), 'سعر المبيع': num(it.sellPrice), 'سعر المستهلك': num(it.consumerPrice), 'الكمية الحالية': r2(st[it.id]?.qty || 0) }));
  const invs = [...db.invoices].sort((a, b) => (a.date < b.date ? 1 : -1)).map(i => ({ 'النوع': INV_TYPES[i.type] || i.type, 'الرقم': i.no, 'سلسلة الترقيم': documentSeries(i), 'المرجع الثابت': documentRef(i), 'التاريخ': i.date, 'الطرف': i.party ? accName(i.party) : '', 'الدفع': i.pay === 'cash' ? 'نقدي' : 'آجل', 'الصافي': invTotals(i).net, 'عدد المواد': i.lines.length, 'ملاحظة': i.note || '' }));
  // Preserve first-match semantics even in imported data with duplicate item IDs.
  const itemIndex=new Map();
  for(const item of db.items) if(!itemIndex.has(item.id)) itemIndex.set(item.id,item);
  const lines = []; db.invoices.forEach(i => i.lines.forEach(l => lines.push({ 'التاريخ': i.date, 'النوع': INV_TYPES[i.type] || i.type, 'رقم الفاتورة': i.no, 'سلسلة الترقيم': documentSeries(i), 'المرجع الثابت': documentRef(i), 'الطرف': i.party ? accName(i.party) : '', 'المادة': lineName(l, itemIndex.get(l.item)), 'الكمية': num(l.qty), 'السعر': num(l.price), 'المجموع': r2(num(l.qty) * num(l.price)) })));
  return { 'الزبائن': partyRows(customers()), 'الموردين': partyRows(suppliers()), 'المواد': items, 'الفواتير': invs, 'تفاصيل الفواتير': lines };
}
// مسح كل بيانات الشركة من هالموبايل (المندوب الموقوف، أو «خروج ومسح»)
// keepPos: موبايل نقطة بيع منخلّيه نقطة بيع (بيقدر يبعت طلب تفعيل من جديد) بس بلا بيانات
async function wipeLocalData(keepPos) {
  const empty = seed(), j = JSON.stringify(empty);
  if (window.Store) {
    if (!(await Store.write(j))) throw new Error('تعذّر حفظ حالة الجهاز — لم تُحذف النسخ الاحتياطية');
  } else localStorage.setItem(KEY, j);
  db = empty; _eng = null; _acc = null;
  if (window.Store) { for (const k of await Store.keys('bak:')) await Store.del(k); }
  try {
    Object.keys(localStorage).filter(k => /^daftar_draft|^daftar_last_backup$|^daftar_pos_reps$/.test(k) || (!keepPos && /^daftar_(pos_device|rep_name)$/.test(k))).forEach(k => localStorage.removeItem(k));
  } catch (e) { /* */ }
  const co = document.getElementById('coName'); if (co) co.textContent = db.settings.company;
}

/* ---- النسخة الاحتياطية الأوتوماتيكية: كل يوم نسخة على هالموبايل (آخر 7 أيام)، وبترجعلها بكبسة ---- */
const AUTO_DAYS = 7;
// A provenance label prevents accidental cross-company file restore; it is not
// a signature or authorization. Legacy raw files have no verified company.
const backupCompany = () => window.Cloud ? Cloud.info().company || null : null;
function backupFilePayload(data, company = backupCompany()) {
  return company ? {format:'alnoor-company-backup-v1',company,db:data} : data;
}
function backupFileLedger(raw) {
  if(raw?.format !== 'alnoor-company-backup-v1') return raw;
  if(typeof raw.company !== 'string' || !raw.company || !validBackup(raw.db))
    throw new Error('الملف غير صالح');
  if(raw.company !== backupCompany())
    throw new Error('النسخة تخص شركة أخرى — لم يتم استبدال البيانات');
  return raw.db;
}
function hasUserData(d = db) {
  if (!d) return false;
  const std = new Set(seed().accounts.map(a => a.id));
  return ['items','invoices','vouchers','entries','transfers'].some(k => (d[k] || []).length > 0) ||
    (d.accounts || []).some(a => !std.has(a.id));
}
const bkOk = () => !!(window.Store && Store.info().idb) && !isSeller();
async function autoBackup(force) {
  // لا نسخة فارغة ومضللة: قبل ما تنزل بيانات الشركة أو على دفتر جديد ما فيه شي
  if (!bkOk() || window.__tabInactive || !hasUserData()) return;
  try {
    const key = 'bak:' + today(), have = await Store.keys('bak:');
    const old = have.includes(key) ? await Store.get(key) : null;
    const stale = old && !hasUserData(JSON.parse(old).db);
    if (!old || stale || force) await Store.put(key, JSON.stringify({ at: Date.now(), company: backupCompany(), db }));
    const days = (await Store.keys('bak:')).filter(k => /^bak:\d{4}-\d\d-\d\d$/.test(k)).sort().reverse();
    for (const k of days.slice(AUTO_DAYS)) await Store.del(k);
  } catch (e) { /* ما منوقّف البرنامج إذا ما زبطت النسخة */ }
}
// نسخة «قبل آخر رجوع»: قبل أي شي بيستبدل كل البيانات (رجوع لنسخة، استعادة ملف، بيانات تجريبية، مسح الكل)
async function snapshotPre() {
  if (!(window.Store && Store.info().idb)) {
    toast('لا يمكن ضمان نسخة احتياطية قبل الاستبدال — نزّل نسخة من بياناتك أولاً', 1);
    return false;
  }
  try {
    const raw=JSON.stringify({at:Date.now(),company:backupCompany(),db});
    await Store.put('bak:pre',raw);
    if(await Store.get('bak:pre')!==raw)throw Error('لم يتم تأكيد نسخة الإنقاذ');
    return true;
  } catch (e) { toast('تعذّر حفظ نسخة الإنقاذ — لم تُستبدل البيانات', 1); return false; }
}
// Never replace the ledger while unsent operations, a conflict or a recovery
// decision exists. Check twice, around the asynchronous rescue snapshot.
function backupReplacementAllowed() {
  if(window.__tabInactive)return false;
  const ci=window.Cloud?Cloud.info():null;
  if(ci&&(ci.pending||ci.busy||ci.reviewPending||ci.recoveryPending)){
    toast('توجد عمليات معلّقة أو مراجعة غير مكتملة — أكمل المزامنة والمراجعة قبل الاستعادة أو المسح',1);
    return false;
  }
  // A local queue check cannot see offline work on another device. Until a
  // server-side restore generation and write fence exist, deny destructive
  // replacement for every linked company, even with an empty local queue.
  if(ci?.company){
    toast('الاستعادة والمسح لشركة مرتبطة بالسحابة موقوفان مؤقتاً لحماية عمليات الأجهزة الأخرى — تنزيل النسخ متاح',1);
    return false;
  }
  // بعد تسجيل الخروج بتضل بيانات الشركة عالجهاز: ما بتنستبدل من دون حساب مالكها
  if(ci?.dataCompany){
    toast('سجّل الدخول أولاً — لا يمكن استبدال بيانات شركة بعد تسجيل الخروج',1);
    return false;
  }
  return true;
}
// استعادة نسخة: المحلي غير المرتبط كما كان؛ الشركة المرتبطة عبر الاستعادة الطارئة على الخادم فقط
async function restoreLedger(d, source) {
  // Files and local snapshots may never replace a linked company's ledger.
  if (window.Cloud && Cloud.info().company) {
    const ci=Cloud.info();
    if(ci.pending||ci.busy||ci.reviewPending||ci.recoveryPending) return backupReplacementAllowed();
    toast('الاستعادة والمسح من الملفات موقوفان مؤقتاً — اختر نسخة موثوقة من الخادم',1);
    return false;
  }
  return await replaceLedgerSafely(d);
}
async function replaceLedgerSafely(d) {
  if(!canSaveDocument()||!backupReplacementAllowed())return false;
  const before=JSON.stringify(db), company=window.Cloud?Cloud.info().company:null;
  window.__savingDocument=true;
  try {
    if(!(await snapshotPre()))return false;
    if(!backupReplacementAllowed()||JSON.stringify(db)!==before||(window.Cloud?Cloud.info().company:null)!==company){
      toast('تغيّرت البيانات أو الشركة أثناء تجهيز الاستعادة — لم يتم الاستبدال',1);return false;
    }
  }finally{window.__savingDocument=false;}
  if(!canSaveDocument()||!backupReplacementAllowed())return false;
  const sd=seed();
  db={...sd,...d,settings:{...sd.settings,...d.settings}};
  return await saveConfirmed();
}
function validBackup(d) {
  // A full restore is destructive. Never fill missing collections with empty seed data.
  const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
  const id = v => (typeof v === 'string' && v.trim().length > 0) || (typeof v === 'number' && Number.isSafeInteger(v));
  const number = v => (typeof v === 'number' || typeof v === 'string' && v.trim() !== '') && Number.isFinite(Number(v));
  const kinds = ['accounts','items','groups','invoices','vouchers','entries','transfers'];
  if (!object(d) || d.__salesProjection || d.format === 'alnoor-period-ledger-v1') return false;
  if (!['settings','seq'].every(k => own(d,k) && object(d[k]))) return false;
  if (!kinds.every(k => own(d,k) && Array.isArray(d[k]) && d[k].every(object))) return false;
  if (!d.accounts.length) return false;
  // Validate persisted invoice shape, not today's accounting rules: old prices and
  // optional fields must survive unchanged. Do not repair or renumber records here.
  // Reject ambiguous identities and dangling invoice references before replacement.
  const uniqueIds = rows => {
    const seen = new Set();
    for (const row of rows) {
      if (!id(row.id) || seen.has(String(row.id))) return false;
      seen.add(String(row.id));
    }
    return true;
  };
  if (![d.accounts, d.items, d.invoices].every(uniqueIds)) return false;
  const accountIds = new Set(d.accounts.map(a => a.id));
  const itemIds = new Set(d.items.map(it => it.id));
  const optionalAccount = v => v == null || v === '' || accountIds.has(v);
  const types = ['sale','purchase','saleReturn','purchaseReturn'];
  return d.invoices.every(inv =>
    id(inv.id) && types.includes(inv.type) && typeof inv.date === 'string' && inv.date.trim() !== '' &&
    optionalAccount(inv.party) && optionalAccount(inv.cashAcc) &&
    Array.isArray(inv.lines) && inv.lines.length > 0 &&
    inv.lines.every(line => object(line) && id(line.item) && itemIds.has(line.item) && number(line.qty) && number(line.price))
  );
}
async function autoBackupList() {
  if (!bkOk()) return [];
  const ks = (await Store.keys('bak:')).sort().reverse();
  const out = [];
  for (const k of ks) {
    const raw = await Store.get(k); if (!raw) continue;
    let o = null; try { o = JSON.parse(raw); } catch (e) { continue; }
    if(!o?.db||!Array.isArray(o.db.accounts))continue;
    if(k.startsWith('bak:update-')){
      const ci=window.Cloud?Cloud.info():null;
      if((o.company||null)!==(ci?.company||ci?.dataCompany||null)||(o.userId&&o.userId!==ci?.userId))continue;
    }
    out.push({ k, at: o.at, size: raw.length, inv: (o.db.invoices || []).length, vch: (o.db.vouchers || []).length, items: (o.db.items || []).length, raw });
  }
  return out;
}
async function autoBackupCard(el) {
  if (!el) return;
  if (!bkOk()) { el.innerHTML = window.Store && !Store.info().idb ? '<p class="muted">النسخ التلقائية تحتاج إلى تخزين IndexedDB، وهذا الجهاز لا يدعمه.</p>' : ''; return; }
  const list = await autoBackupList(); if (!el.isConnected) return;
  const row = b => {
    const t = new Date(b.at), when = b.k.startsWith('bak:update-') ? '🛡️ نسخة قبل التحديث — '+t.toLocaleString('ar-SY') : b.k === 'bak:pre' ? '↩️ قبل آخر رجوع' : '📅 ' + b.k.slice(4) + ' ' + t.toTimeString().slice(0, 5);
    return `<div class="bk-row"><div><b>${when}</b><br><small class="muted">${b.inv} فاتورة، ${b.vch} سند، ${b.items} مادة — ${mbTxt(b.size)}</small></div>
      <div class="acts"><button class="btn" data-bk="back" data-k="${b.k}" ${b.k.startsWith('bak:update-')?'hidden disabled':''}>↩️ رجوع</button><button class="btn" data-bk="dl" data-k="${b.k}">⬇️</button></div></div>`;
  };
  el.innerHTML = `<p style="margin-top:12px"><b>🗓 النسخ التلقائية على هذا الجهاز</b> <small class="muted">(نسخة كل يوم، آخر ${AUTO_DAYS} أيام)</small></p>` +
    (list.length ? list.map(row).join('') : '<p class="muted">لا توجد بعد — تُنشأ أول نسخة الآن.</p>');
  el.onclick = async e => {
    const b = e.target.closest('[data-bk]'); if (!b) return;
    const it = list.find(x => x.k === b.dataset.k); if (!it) return;
    if (b.dataset.bk === 'dl') {
      const f = new File([it.raw.length ? JSON.stringify(backupFilePayload(JSON.parse(it.raw).db, JSON.parse(it.raw).company || null), null, 1) : ''], `النور-نسخة-${it.k.slice(4)}.json`, { type: 'application/json' });
      const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000);
      return;
    }
    if(it.k.startsWith('bak:update-')){toast('نسخة التحديث للتنزيل والمراجعة فقط — لا تستبدل الدفتر بها',1);return;}
    const label = it.k === 'bak:pre' ? 'الحالة التي كانت قبل آخر استرجاع' : 'يوم ' + it.k.slice(4);
    if (!confirm(`سيعود كل شيء كما كان ${label}:\n${it.inv} فاتورة، ${it.vch} سند، ${it.items} مادة.\n\n${window.Cloud && Cloud.info().company ? 'لشركة مرتبطة: استعادة طارئة على الخادم للمالك فقط، وتُعزل العمليات غير المرفوعة على الأجهزة الأخرى.' : 'يُستبدل دفتر هذا الجهاز فقط.'}\n(تُحفظ الحالة الحالية أولاً، ويمكنك العودة إليها)\n\nمتابعة؟`)) return;
    b.disabled = true;
    try {
      if (!canSaveDocument()) { b.disabled = false; return; }
      const saved = JSON.parse(it.raw);
      const d = backupFileLedger(backupFilePayload(saved.db,saved.company || null));
      if (!validBackup(d)) throw new Error('النسخة تالفة');
      // Keep the current database, even when returning to the last restore point.
      if (!(await restoreLedger(d, saved.company || null))) { b.disabled = false; return; }
      toast('✓ رجعت البيانات ل' + label); go('#/');
    } catch (err) { toast('تعذّر الاسترجاع: ' + (err && err.message || err), 1); b.disabled = false; }
  };
}
/* ---- النسخ اليومية على السحابة: بتضل إذا ضاع الموبايل، وبترجعلها من أي جهاز ---- */
async function cloudBackupCard(el) {
  if (!el || !window.Cloud) return;
  const ci = Cloud.info();
  if (ci.member) { el.innerHTML = ''; return; }
  const title = `<p style="margin-top:12px"><b>☁️ النسخ اليومية على السحابة</b> <small class="muted">(نسخة كل يوم، آخر 30 يوم — بتضل حتى لو ضاع الموبايل)</small></p>`;
  if (!ci.owner) { el.innerHTML = title + '<p class="muted">⚠️ تعمل هذه النسخ فقط عند تفعيل <b>المزامنة السحابية</b> (في الأعلى). بدونها، إذا فُقد الجهاز أو مُسح المتصفح تضيع البيانات وكل النسخ التي عليه.</p>'; return; }
  el.innerHTML = title + '<p class="muted">جارٍ التحميل…</p>';
  let list = [], err = '', verified = [], verifiedErr = '';
  try { list = await Cloud.backupList(); } catch (e) { err = e.message; }
  try { verified = await Cloud.verifiedSnapshotList(); } catch (e) { verifiedErr = e.message; }
  if (!el.isConnected || Cloud.info().company !== ci.company || Cloud.info().userId !== ci.userId || !Cloud.info().owner) return;
  const tblMissing = /supabase\.sql/.test(err);
  const row = b => {
    const n = b.info || {}, t = b.created_at ? new Date(b.created_at).toTimeString().slice(0, 5) : '';
    return `<div class="bk-row"><div><b>📅 ${esc(b.day)} ${t}</b><br><small class="muted">${num(n.inv)} فاتورة، ${num(n.vch)} سند، ${num(n.items)} مادة — ${mbTxt(num(b.size))}</small></div>
      <div class="acts"><button class="btn" data-cb="back" data-d="${esc(b.day)}">↩️ رجوع</button><button class="btn" data-cb="dl" data-d="${esc(b.day)}">⬇️</button></div></div>`;
  };
  el.innerHTML = title +
    (tblMissing ? '<p class="muted">⚠️ قاعدة البيانات بحاجة إلى تحديث: افتح Supabase ← SQL Editor ← الصق ملف <b>supabase.sql</b> كاملاً ← Run (مرة واحدة).</p>'
      : err ? `<p class="muted">⚠️ ما قدرنا نجيب النسخ: ${esc(err)}</p>`
      : list.length ? list.map(row).join('') : '<p class="muted">لا توجد بعد — تُنشأ أول نسخة مع المزامنة القادمة.</p>') +
    '<div class="acts"><button class="btn" data-cb="now">☁️ نسخة الآن</button></div>' +
    '<p style="margin-top:16px"><b>🔒 نسخ موثوقة من الخادم</b></p><p class="muted">النسخ القديمة للتحميل فقط. أنشئ نسخة موثوقة بعد المزامنة؛ الاستعادة تستبدل الدفتر السحابي وتعزل العمليات القديمة.</p>' +
    (verifiedErr ? '<p class="muted">الاستعادة الموثوقة غير متاحة: '+esc(verifiedErr)+'</p>' :
      (verified.length ? verified.map(v=>`<div class="bk-row"><div><b>نسخة #${esc(String(v.id))}</b><br><small class="muted">${esc(v.created_at || '')} — ${num(v.record_count)} سجل</small></div><div class="acts"><button class="btn" data-cb="verified-restore" data-id="${v.id}">استعادة موثوقة</button></div></div>`).join('') : '<p class="muted">لا توجد نسخ موثوقة بعد.</p>')+
      '<div class="acts"><button class="btn" data-cb="verified-capture">إنشاء نسخة موثوقة الآن</button></div>')+
    (Cloud.info().verifiedRestorePending ? '<p class="muted">طلب استعادة لم يُؤكّد بعد. أعد الطلب نفسه قبل متابعة المزامنة.</p><button class="btn" data-cb="verified-retry">متابعة طلب الاستعادة</button>' : '');
  el.onclick = async e => {
    const b = e.target.closest('[data-cb]'); if (!b) return;
    if (Cloud.info().company !== ci.company || Cloud.info().userId !== ci.userId || !Cloud.info().owner) return toast('تغيّرت الشركة أو الجلسة',1);
    const action = b.dataset.cb;
    if (action === 'verified-capture' || action === 'verified-restore' || action === 'verified-retry') {
      b.disabled=true;
      try {
        if (action==='verified-capture') {
          if (!canSaveDocument()) return;
          await Cloud.captureVerifiedSnapshot(); toast('تم إنشاء نسخة موثوقة');
        } else {
          if (action!=='verified-retry' && !canSaveDocument()) return;
          const id=action==='verified-retry' ? null : Number(b.dataset.id);
          if (id!==null && !verified.some(v=>v.id===id)) throw new Error('اختر نسخة موثوقة من القائمة');
          if (await Cloud.restoreVerifiedSnapshot(id)) { toast('تمت الاستعادة والمزامنة'); go('#/'); return; }
        }
      } catch(e) { toast(e.message,1); }
      finally { b.disabled=false; if(el.isConnected) cloudBackupCard(el); }
      return;
    }
    const day = b.dataset.d;
    if(action==='back') return toast('الاستعادة والمسح من النسخ القديمة موقوفان مؤقتاً — اختر نسخة موثوقة من الخادم',1);
    if (b.dataset.cb === 'now') {
      b.disabled = true;
      try { await Cloud.cloudBackup(true); toast('✓ انحفظت نسخة على السحابة'); cloudBackupCard(el); }
      catch (err2) { toast('تعذّر إنشاء النسخة: ' + err2.message, 1); b.disabled = false; }
      return;
    }
    b.disabled = true;
    let d;
    try {
      if (backupCompany() !== ci.company || !Cloud.info().owner) throw Error('تغيّرت الشركة');
      d = await Cloud.backupGet(day);
      if (backupCompany() !== ci.company || !Cloud.info().owner) throw Error('تغيّرت الشركة أثناء تنزيل النسخة');
    } catch (err2) { toast('ما قدرنا نجيب النسخة: ' + err2.message, 1); b.disabled = false; return; }
    b.disabled = false;
    if (b.dataset.cb === 'dl') {
      const f = new File([JSON.stringify(backupFilePayload(d,ci.company), null, 1)], `النور-نسخة-سحابة-${day}.json`, { type: 'application/json' });
      const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000);
      return;
    }
  };
}
// كل ما ينفتح البرنامج أو يرجع للواجهة: إذا اليوم لسا ما انعملت نسخة منعملها
setTimeout(() => autoBackup(), 4000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => autoBackup(), 2000); });

function backupShare() {
  const stamp = today(), data = backupData();
  const full = new File([JSON.stringify(backupFilePayload(db), null, 1)], `النور-نسخة-كاملة-${stamp}.txt`, { type: 'text/plain' });
  const csvs = Object.entries(data).map(([n, rows]) => new File([toCsv(rows)], `النور-${n}-${stamp}.csv`, { type: 'text/csv' }));
  const files = [full, ...csvs];
  const done = msg => { try { localStorage.setItem(BK_KEY, String(Date.now())); } catch (e) { /* */ } toast(msg); if (/^#?\/?$/.test(location.hash)) route(); };
  const download = async () => {
    // بديل: تنزيل الملفات عالموبايل (النسخة الكاملة + ملف إكسل واحد فيه كل الجداول)
    const out = [new File([full], `النور-نسخة-كاملة-${stamp}.json`, { type: 'application/json' })];
    try {
      await loadXlsx();
      const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] };
      Object.entries(data).forEach(([n, rows]) => { const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'لا توجد بيانات' }]); ws['!views'] = [{ RTL: true }]; XLSX.utils.book_append_sheet(wb, ws, n); });
      out.push(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], `النور-${stamp}.xlsx`));
    } catch (e) { out.push(...csvs); }
    out.forEach((f, k) => setTimeout(() => { const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000); }, k * 500));
    done('✓ نُزّلت ملفات النسخة الاحتياطية في مجلد التنزيلات — ارفعها إلى درايف');
  };
  // المشاركة لازم تبلّش فوراً بعد الكبسة (بلا انتظار) وإلا كروم بيرفض
  if (navigator.share && navigator.canShare && navigator.canShare({ files })) {
    navigator.share({ files, title: 'نسخة احتياطية — ' + APP_NAME })
      .then(() => done('✓ انحفظت النسخة الاحتياطية'))
      .catch(e => { if (e && e.name === 'AbortError') return; download(); });
    return;
  }
  download();
}
