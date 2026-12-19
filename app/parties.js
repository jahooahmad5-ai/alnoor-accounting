'use strict';
// دفتر — العملاء والموردون والديون
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- العملاء والموردون ------------------------- */
function partyForm(a, kind) {
  const parent = kind === 'c' ? 'customers' : 'suppliers';
  const fl = [
    { k: 'name', l: 'الاسم', req: 1 }, { k: 'phone', l: 'الهاتف' },
    { k: 'address', l: 'العنوان' }, { k: 'code', l: 'الرمز' },
  ];
  if (!a) fl.push({ k: 'openBal', l: kind === 'c' ? 'رصيد افتتاحي (له علينا ← اكتب بالسالب)' : 'رصيد افتتاحي (لنا عليه ← اكتب بالسالب)', t: 'number', full: 1 });
  fl.push({ k: 'aliases', l: 'أسماء أخرى (كما تلفظه أو تكتبه — كل اسم في سطر)', t: 'textarea', full: 1 });
  fl.push({ k: 'notes', l: 'ملاحظات', t: 'textarea', full: 1 });
  if (a) fl.splice(2, 0, { k: 'waDirect', l: '📲 واتساب', t: 'select', opts: [['1', 'أرسل مباشرة إلى رقمه'], ['0', 'اسألني كل مرة']] });
  const vals = a ? { ...a, aliases: (a.aliases || []).join('\n'), waDirect: waMap()[a.id] === 'ask' || (!waAutoOn() && !waDirectFor(a)) ? '0' : '1' } : { code: nextCode(acc(parent)) };
  if (!a) reserveNo('entry'); // لقيد الرصيد الافتتاحي (إذا انكتب)
  modal(a ? 'تعديل' : (kind === 'c' ? 'عميل جديد' : 'مورد جديد'), fields(fl, vals), {
    onSave: d => {
      const code = (d.code || '').trim() || nextCode(acc(parent));
      if (db.accounts.some(x => x.code === code && x !== a)) { toast('الرمز مستخدم مسبقاً', 1); return false; }
      const aliases = String(d.aliases || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
      if (a) {
        Object.assign(a, { name: d.name.trim(), phone: d.phone, address: d.address, notes: d.notes, code, aliases });
        const ph = waPhone(d.phone);
        if (d.waDirect === '1' && ph) waSetDirect(a.id, ph); else if (d.waDirect === '0') waSetDirect(a.id, 'ask'); else waSetDirect(a.id, '');
      }
      else {
        const na = { id: uid(), code, name: d.name.trim(), type: acc(parent).type, parent, group: false, phone: d.phone, address: d.address, notes: d.notes, aliases };
        db.accounts.push(na);
        const ob = r2(num(d.openBal));
        if (ob) {
          const dr = kind === 'c' ? ob > 0 : ob < 0, v = Math.abs(ob);
          db.entries.push({ id: uid(), ...newNo('entry'), date: db.settings.startDate, desc: 'رصيد افتتاحي — ' + na.name,
            lines: [{ acc: na.id, dr: dr ? v : 0, cr: dr ? 0 : v, note: '' }, { acc: 'capital', dr: dr ? 0 : v, cr: dr ? v : 0, note: '' }] });
        }
      }
      save(); toast('تم الحفظ'); route();
    },
  });
}
V.parties = (id, q, view) => {
  const k = q.t === 's' && !isSeller() ? 's' : 'c';
  const list = k === 'c' ? customers() : suppliers();
  const R = rollAll();
  let total = 0;
  const rows = list.map(a => {
    const b = natural(a, R[a.id]); total += b;
    return `<tr data-name="${esc(a.name + ' ' + (a.phone || ''))}"><td class="n pt-code">${esc(a.code)}</td><td class="pt-name">${esc(a.name)}</td><td class="n pt-ph">${esc(a.phone || '')}</td>
    <td class="n pt-bal ${b > 0 ? (k === 'c' ? 'pos' : 'neg') : ''}">${fmt(b)}</td>
    <td class="ac"><a class="mini" href="#/report/statement?acc=${a.id}">كشف حساب</a>
      <button class="mini wa" data-act="wa" data-id="${a.id}">واتساب</button>
      <a class="mini" href="#/vouchers?new=${k === 'c' ? 'receipt' : 'payment'}&acc=${a.id}">${k === 'c' ? 'قبض' : 'دفع'}</a>
      <button class="mini" data-act="edit" data-id="${a.id}">تعديل</button><button class="mini red" data-act="del" data-id="${a.id}">حذف</button></td></tr>`;
  }).join('');
  view.innerHTML = head('العملاء والموردون', `${k === 'c' ? '' : ''}<button class="btn" data-act="import">📥 استيراد Excel</button><button class="btn pri" data-act="add">+ ${k === 'c' ? 'عميل' : 'مورد'} جديد</button>`) + `
    <div class="tabs"><a href="#/parties?t=c" class="${k === 'c' ? 'on' : ''}">العملاء (${customers().length})</a><a href="#/parties?t=s" class="${k === 's' ? 'on' : ''}">الموردون (${suppliers().length})</a></div>
    <div class="card"><input class="search" id="q" placeholder="🔎 بحث بالاسم أو الهاتف" style="margin-bottom:10px">
    ${table(['الرمز', 'الاسم', 'الهاتف', k === 'c' ? 'الرصيد (لنا عليه)' : 'الرصيد (له علينا)', ''], rows,
      `<tr><td colspan="3">الإجمالي</td><td class="n">${fmt(total)}</td><td></td></tr>`, 'pt-tbl')}</div>`;
  $('#q', view).oninput = e => { const s = e.target.value.trim(); $$('tbody tr[data-name]', view).forEach(tr => (tr.style.display = tr.dataset.name.includes(s) ? '' : 'none')); };
  onAct(view, {
    add: () => partyForm(null, k),
    import: () => window.ItemImport && ItemImport.openParties(k),
    edit: id => partyForm(acc(id), k),
    wa: id => { const a = acc(id); waSend(a, waBalanceText(a)); },
    del: id => {
      if (isWalkin(id)) return toast(`«${WALKIN_NAME}» لا يُحذف`, 1);
      if (hasMoves(id)) return toast('لا يمكن الحذف: يوجد حركات على هذا الحساب', 1);
      if (!confirm('تأكيد الحذف؟')) return;
      // ما منمسحه نهائياً: منأرشفه (بيختفي من القوائم). إذا موبايل تاني باعه وهو بلا نت، بيرجع يبيّن مع دينه بدل ما يضيع
      const a = acc(id); if (a) a.archived = Date.now(); save(); route();
    },
  });
};

/* ------------------------- الديون (ديون الزباين علينا) ------------------------- */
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
function waDebtText(d) {
  let s = `${waHead()}\nمرحباً ${d.a.name} 👋\nتذكير لطيف برصيد حسابكم بتاريخ ${today()}:\n${balWords(d.a, d.bal)}\n`;
  if (d.oldest) s += `أقدم مبلغ مستحق من تاريخ ${d.oldest}\n`;
  if (d.promise) s += `موعد السداد المتفق عليه: ${d.promise}\n`;
  return s + 'نرجو التكرّم بالسداد، وشكراً لتعاملكم معنا 🌹';
}
function debtSetup(a) {
  modal('📅 موعد السداد وسقف الدين — ' + a.name, fields([
    { k: 'promise', l: 'وعد يدفع بتاريخ', t: 'date' },
    { k: 'limit', l: `سقف الدين (${cur()}) — الحقل الفارغ يعني دون سقف`, t: 'number' },
    { k: 'promiseNote', l: 'ملاحظة (ما تم الاتفاق عليه)', full: 1 },
  ], { promise: a.promise || '', limit: a.limit || '', promiseNote: a.promiseNote || '' }), {
    extra: a.promise ? '<button type="button" class="btn" id="pClr">✔️ إلغاء الموعد</button>' : '',
    onSave: d => {
      const lim = r2(num(d.limit));
      if (lim < 0) { toast('السقف لازم يكون رقم موجب', 1); return false; }
      a.promise = d.promise || ''; a.promiseNote = (d.promiseNote || '').trim(); a.limit = lim || '';
      save(); toast('تم الحفظ'); route();
    },
  });
  const c = $('#pClr'); if (c) c.onclick = () => { a.promise = ''; a.promiseNote = ''; save(); $('#dlg').close(); toast('انشال الموعد'); route(); };
}
// ➕ إضافة دين على زبون: «أعطيته مصاري» = سند دفع من الصندوق، «دين قديم» = قيد (الزبون مدين / رأس المال دائن)
function addDebt(preAcc) {
  const custs = customers().filter(a => !isWalkin(a.id));
  if (!custs.length) { toast('لا يوجد زبائن — أضف زبوناً أولاً', 1); return go('#/parties?t=c'); }
  reserveNo('payment'); reserveNo('entry');
  const f = modal('➕ إضافة دين على زبون', fields([
    { k: 'acc', l: 'الزبون', t: 'select', opts: accOpts(custs, '— اختر الزبون —'), req: 1, full: 1 },
    { k: 'kind', l: 'ما أصل الدين؟', t: 'select', opts: [['cash', '💵 أعطيته مبلغاً الآن (يُخصم من الصندوق)'], ['old', '📜 دين قديم / رصيد سابق (لا يتأثر الصندوق)']], full: 1 },
    { k: 'amount', l: `المبلغ (${cur()})`, t: 'number', req: 1 },
    { k: 'date', l: 'التاريخ', t: 'date', req: 1 },
    { k: 'cashAcc', l: 'من الصندوق', t: 'select', opts: accOpts(cashAccounts()) },
    { k: 'note', l: 'البيان', ph: 'مثلاً: سلفة', full: 1 },
  ], { acc: preAcc || '', kind: 'cash', date: today(), cashAcc: cashAccounts()[0]?.id }) + '<p class="muted" id="dEq" style="font-size:13px;margin:4px 0 0;white-space:pre-line"></p>', {
    saveText: '➕ أضف الدين',
    onSave: d => {
      const a = acc(d.acc), amount = r2(num(d.amount));
      // مش من قائمة «custs» القديمة: الزبون الجديد يلي انضاف من خانة البحث هلق ما بيكون فيها
      if (!a || !customers().includes(a) || isWalkin(a.id)) { toast('اختر الزبون', 1); return false; }
      if (amount <= 0) { toast('أدخل مبلغاً صحيحاً', 1); return false; }
      const note = (d.note || '').trim();
      if (d.kind === 'old') {
        db.entries.push({ id: uid(), ...newNo('entry'), date: d.date, desc: `دين سابق على ${a.name}${note ? ' — ' + note : ''}`,
          lines: [{ acc: a.id, dr: amount, cr: 0, note }, { acc: 'capital', dr: 0, cr: amount, note }] });
      } else {
        if (!d.cashAcc) { toast('اختر الصندوق', 1); return false; }
        db.vouchers.push({ id: uid(), type: 'payment', ...newNo('payment'), created: Date.now(), date: d.date, amount, acc: a.id, cashAcc: d.cashAcc, note: note || 'دين (سلفة)', cur: 'base', rate: '' });
      }
      save(); toast(`✅ أُضيف ${fmt(amount)} ${cur()} على حساب ${a.name}`); route();
    },
  });
  const sel = $('[name=acc]', f); enhancePartySelect(sel);
  // المبلغ بالعملة القديمة: دغري تحت خانة المبلغ
  const hOld = document.createElement('div'); hOld.className = 'amt-old'; hOld.id = 'dOld'; $('[name=amount]', f).closest('.fld').appendChild(hOld);
  const upd = () => {
    const old = $('[name=kind]', f).value === 'old', a = acc(sel.value), amt = num($('[name=amount]', f).value);
    $('[name=cashAcc]', f).closest('.fld').style.display = old ? 'none' : '';
    hOld.textContent = amt && oldOn() ? `بالقديم: ${oldAmt(amt)}` : '';
    $('#dEq', f).textContent = [
      a ? `رصيده الآن: ${fmt(partyBal(a))} ← بعد الإضافة: ${fmt(r2(partyBal(a) + amt))} ${cur()}${oldOn() ? ` (بالقديم ${oldAmt(r2(partyBal(a) + amt))})` : ''}` : '',
    ].filter(Boolean).join('\n');
  };
  f.oninput = f.onchange = upd; upd();
}
// ✅ تصفية الحساب: قبض كامل الرصيد بكبسة — وإذا دفع أقل، الباقي بينسجّل «حسم ممنوح» (مصروف) والحساب بيتسكّر عالصفر
function discAllowedAcc() {
  let a = acc('discAllowed');
  if (!a) { db.accounts.push(a = { id: 'discAllowed', code: nextCode(acc('expenses')), name: 'حسم ممنوح للزبائن', type: 'expense', parent: 'expenses', group: false }); _acc = null; }
  return a;
}
function settleDebt(id) {
  const a = acc(id), B = a ? r2(partyBal(a)) : 0;
  if (!a || B <= 0) return toast('لا يوجد عليه شيء — الحساب مسدّد', 1);
  reserveNo('receipt'); reserveNo('entry');
  const f = modal('✅ تصفية حساب ' + a.name, `<div class="settle-bal">عليه: <b>${fmt(B)} ${esc(cur())}</b>${oldOn() ? ` <small class="muted">(بالقديم ${oldAmt(B)})</small>` : ''}</div>` + fields([
    { k: 'paid', l: `كم دفع؟ (${cur()})`, t: 'number' },
    { k: 'cashAcc', l: 'إلى الصندوق', t: 'select', opts: accOpts(cashAccounts()) },
    { k: 'date', l: 'التاريخ', t: 'date', req: 1 },
    { k: 'note', l: 'ملاحظة', full: 1 },
  ], { paid: B, cashAcc: cashAccounts()[0]?.id, date: today() }) + '<p id="stInfo" class="settle-info"></p>', {
    saveText: '✅ صفّي الحساب',
    onSave: d => {
      const paid = r2(num(d.paid)), rest = r2(B - paid), note = (d.note || '').trim();
      if (paid < 0) { toast('المبلغ لازم يكون موجب', 1); return false; }
      if (paid > B) { toast(`المبلغ أكبر مما عليه (${fmt(B)}) — للزيادة أنشئ سند قبض عادياً`, 1); return false; }
      if (paid > 0 && !d.cashAcc) { toast('اختر الصندوق', 1); return false; }
      if (rest > 0 && !confirm(`ستسامح ${a.name} بمبلغ ${fmt(rest)} ${cur()} (يُسجَّل حسماً ممنوحاً). هل أنت متأكد؟`)) return false;
      if (paid > 0) db.vouchers.push({ id: uid(), type: 'receipt', ...newNo('receipt'), created: Date.now(), date: d.date, amount: paid, acc: a.id, cashAcc: d.cashAcc, note: 'تصفية حساب' + (note ? ' — ' + note : ''), cur: 'base', rate: '' });
      if (rest > 0) {
        const da = discAllowedAcc();
        db.entries.push({ id: uid(), ...newNo('entry'), date: d.date, desc: `حسم ممنوح — تصفية حساب ${a.name}${note ? ' — ' + note : ''}`,
          lines: [{ acc: da.id, dr: rest, cr: 0, note }, { acc: a.id, dr: 0, cr: rest, note }] });
      }
      a.promise = ''; a.promiseNote = '';
      save(); toast(`✅ أُغلق حساب ${a.name}${rest > 0 ? ` (مع مسامحة بمبلغ ${fmt(rest)})` : ''}`); route();
    },
  });
  const upd = () => {
    const paid = r2(num($('[name=paid]', f).value)), rest = r2(B - paid), info = $('#stInfo', f);
    $('[name=cashAcc]', f).closest('.fld').style.display = paid > 0 ? '' : 'none';
    info.className = 'settle-info ' + (paid > B ? 'bad' : rest > 0 ? 'warn' : 'ok');
    info.textContent = paid > B ? `⚠️ أكبر مما عليه بمقدار ${fmt(r2(paid - B))}`
      : rest > 0 ? `الباقي ${fmt(rest)} ${cur()} ← تسامحه به (يُسجَّل حسماً ممنوحاً)، ويصبح الحساب صفراً`
        : '✔️ دفع كل ما عليه ← يصبح الحساب صفراً';
  };
  f.oninput = f.onchange = upd; upd();
}
// ملف Excel بكل ديون الزبائن (للـ Drive أو الواتساب)
async function debtsXlsx(list) {
  await loadXlsx();
  const C = cur(), total = r2(list.reduce((s, d) => s + d.bal, 0)), amt = `الدين (${C})`;
  const rows = list.map((d, i) => ({ '#': i + 1, 'الزبون': d.a.name, 'الهاتف': d.a.phone || '', [amt]: d.bal, 'عمر الدين (يوم)': d.age || 0,
    'أقدم دين باقي': d.oldest || '', 'آخر دفعة': d.lastPay || 'لم يدفع', 'موعد الدفع': d.promise || '', 'سقف الدين': d.limit || '' }));
  rows.push({ '#': '', 'الزبون': 'الإجمالي', 'الهاتف': '', [amt]: total });
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!views'] = [{ RTL: true }];
  ws['!cols'] = [5, 28, 18, 14, 14, 13, 13, 13, 12].map(wch => ({ wch }));
  const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'ديون الزبائن');
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
// «📤 تصدير» بصفحة الديون: كل الزبائن المديونين بملف PDF أو Excel، ومن قائمة المشاركة بتختار واتساب أو Drive
function exportDebts() {
  const list = debtors().sort((x, y) => y.bal - x.bal);
  if (!list.length) return toast('لا توجد ديون للتصدير', 1);
  const total = r2(list.reduce((s, d) => s + d.bal, 0));
  const base = `ديون الزبائن — ${db.settings.company || APP_NAME} ${today()}`.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  const f = modal('📤 تصدير ديون الزبائن', `
    <p class="exp-sum"><b>${list.length}</b> زبون مدين — الإجمالي <b>${fmt(total)} ${esc(cur())}</b></p>
    <div class="rc-ways">
      <button type="button" class="btn pri" id="exPdf">📄 ملف PDF</button>
      <button type="button" class="btn" id="exXls">📊 ملف Excel</button>
    </div>
    <p class="muted" id="exMsg" style="margin:10px 0 0">بتطلع قائمة المشاركة: اختار <b>واتساب</b> لتبعته، أو <b>Drive</b> لتحفظه.</p>`);
  const msg = t => { const m = $('#exMsg', f); if (m) m.textContent = t; };
  // الملفات بتتجهّز من أول ما تنفتح النافذة، حتى المشاركة تبلّش دغري مع الكبسة (المتصفح بيرفضها إذا تأخرت)
  const ready = {
    pdf: Receipt.debtsPdf(list).then(b => new File([b], base + '.pdf', { type: 'application/pdf' })),
    xls: debtsXlsx(list).then(b => new File([b], base + '.xlsx', { type: b.type })),
  };
  Object.values(ready).forEach(p => p.catch(() => {}));
  const download = file => {
    const u = URL.createObjectURL(file), el = document.createElement('a');
    el.href = u; el.download = file.name; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(u), 3000);
    msg(`✓ انحفظ «${file.name}» بالتنزيلات`);
  };
  const send = async (k, btn) => {
    let file;
    try { msg('⏳ جارٍ تجهيز الملف…'); file = await ready[k]; } catch (e) { return msg('❌ تعذّر تجهيز الملف: ' + ((e && e.message) || e)); }
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return msg('✓ تمت المشاركة'); } catch (e) {
        if (e && e.name === 'AbortError') return msg('انلغت المشاركة');
        // التجهيز طوّل والمتصفح ما عاد يقبل المشاركة من هالكبسة: كبسة تانية بتبعته دغري (الملف صار جاهز)
        if (e && e.name === 'NotAllowedError') { btn.textContent = '📤 الملف جاهز — اضغط للمشاركة'; return msg('✓ الملف جاهز — اضغط مرة تانية للمشاركة'); }
      }
    }
    download(file);
  };
  $('#exPdf', f).onclick = e => send('pdf', e.currentTarget);
  $('#exXls', f).onclick = e => send('xls', e.currentTarget);
}
V.debts = (id, q, view) => {
  const all = debtors();
  const f = ['30', '60', '90', 'due', 'limit'].includes(q.f) ? q.f : 'all';
  const sort = ['old', 'name', 'pay'].includes(q.s) ? q.s : 'amt';
  const pass = d => f === 'all' || (f === 'due' ? promiseDue(d) : f === 'limit' ? overLimit(d) : d.age > +f);
  const list = all.filter(pass).sort((x, y) =>
    sort === 'old' ? (y.age || 0) - (x.age || 0)
      : sort === 'name' ? x.a.name.localeCompare(y.a.name, 'ar')
        : sort === 'pay' ? (x.lastPay || '').localeCompare(y.lastPay || '') || y.bal - x.bal
          : y.bal - x.bal);
  const sum = fn => r2(all.reduce((s, d) => s + fn(d), 0));
  const total = sum(d => d.bal), ages = AGE_BUCKETS.map((_, i) => sum(d => d.ages[i]));
  const cnt = fn => all.filter(fn).length;
  const custIds = new Set(customers().map(a => a.id)), mo = today().slice(0, 7);
  const got = r2(db.vouchers.filter(v => v.type === 'receipt' && v.date.startsWith(mo) && custIds.has(v.acc)).reduce((s, v) => s + num(v.amount) * docRate(v), 0));
  const C = esc(cur());
  const tab = (k, l, n) => `<a href="#/debts?f=${k}&s=${sort}" class="${f === k ? 'on' : ''}">${l} (${n})</a>`;
  const ago = n => (n === 0 ? 'اليوم' : n === 1 ? 'أمس' : `قبل ${n} يوم`);
  const cards = list.map(d => {
    const a = d.a, pct = d.limit ? Math.min(100, Math.round(d.bal / d.limit * 100)) : 0;
    const cls = d.age > 90 ? 'r' : d.age > 30 ? 'a' : 'g';
    return `<div class="debt ${cls}" data-name="${esc(normAr(a.name + ' ' + (a.phone || '') + ' ' + (a.code || '')))}">
      <div class="debt-top"><div><b>${esc(a.name)}</b>${a.phone ? ` <small class="muted" dir="ltr">${esc(a.phone)}</small>` : ''}</div>
        <div class="debt-amt">${fmt(d.bal)} <small>${C}</small>${oldOn() ? `<small class="muted">بالقديم ${oldAmt(d.bal)}</small>` : ''}</div></div>
      <div class="debt-tags">
        <span class="tag ${cls}">⏳ عمر الدين: ${d.age ? d.age + ' يوم' : 'من اليوم'}</span>
        <span class="tag">${d.lastPay ? '💵 آخر دفعة ' + ago(daysSince(d.lastPay)) : '💵 لم يدفع أي مرة'}</span>
        ${d.promise ? `<span class="tag ${promiseDue(d) ? 'r' : 'p'}">📅 وعد يدفع ${d.promise === today() ? 'اليوم' : esc(d.promise) + (promiseDue(d) ? ' — فات الموعد' : '')}</span>` : ''}
        ${overLimit(d) ? `<span class="tag r">🚫 تجاوز السقف (${fmt(d.limit)})</span>` : ''}
      </div>
      ${d.limit ? `<div class="debt-bar" title="${pct}٪ من السقف"><i style="width:${pct}%" class="${overLimit(d) ? 'r' : pct >= 80 ? 'a' : 'g'}"></i></div>` : ''}
      ${a.promiseNote ? `<p class="muted debt-note">📝 ${esc(a.promiseNote)}</p>` : ''}
      <div class="debt-acts">
        <button class="mini dpay" data-act="pay" data-id="${a.id}">💵 قبض دفعة</button>
        <button class="mini dset" data-act="settle" data-id="${a.id}">✅ تصفية</button>
        <button class="mini wa" data-act="wa" data-id="${a.id}">🟢 تذكير</button>
        <button class="mini" data-act="setup" data-id="${a.id}">📅 موعد / سقف</button>
        <button class="mini" data-act="add" data-id="${a.id}">➕ دين</button>
        <a class="mini" href="#/report/statement?acc=${a.id}">📄 كشف</a>
      </div></div>`;
  }).join('');
  const due = cnt(promiseDue);
  const kOld = v => (oldOn() && v ? `<small class="muted cp-sub">بالقديم ${oldAmt(v)}</small>` : '');
  view.innerHTML = head('💳 الديون', `<button class="btn pri" data-act="add">➕ إضافة دين</button>${all.length ? '<button class="btn" data-act="export">📤 تصدير الديون</button>' : ''}<a class="btn" href="#/parties?t=c">👥 كل العملاء</a>`) + `
    <div class="kpis k2">
      ${kpi('إجمالي الديون لنا', `${fmt(total)} <small>${C}</small>${kOld(total)}`, 'p')}
      ${kpi('عدد المديونين', all.length, 'g')}
      ${kpi('متأخر أكثر من ٣٠ يوماً', `${fmt(r2(ages[1] + ages[2] + ages[3]))} <small>${C}</small>`, 'r')}
      ${kpi('المقبوض من الزبائن هذا الشهر', `${fmt(got)} <small>${C}</small>${kOld(got)}`, 'g')}
    </div>
    ${total ? `<div class="card"><h3>أعمار الديون</h3><div class="age-bar">${ages.map((v, i) => (v ? `<i class="b${i}" style="flex:${v}"></i>` : '')).join('')}</div>
      <div class="age-leg">${ages.map((v, i) => `<span><i class="b${i}"></i>${AGE_BUCKETS[i][2]}: <b>${fmt(v)}</b> <small class="muted">${Math.round(v / total * 100)}٪</small></span>`).join('')}</div></div>` : ''}
    ${due && f !== 'due' ? `<a class="card ob-home" href="#/debts?f=due">📅 <b>${due} زبون</b> موعد دفعتهم اليوم أو فات ← <u>شوفهن</u></a>` : ''}
    <div class="tabs">${tab('all', 'الكل', all.length)}${tab('30', 'أكثر من ٣٠ يوماً', cnt(d => d.age > 30))}${tab('60', 'أكثر من ٦٠', cnt(d => d.age > 60))}${tab('90', 'أكثر من ٩٠', cnt(d => d.age > 90))}${tab('due', '📅 مواعيد', due)}${tab('limit', '🚫 تجاوز السقف', cnt(overLimit))}</div>
    <div class="debt-tools"><input class="search" id="q" placeholder="🔎 بحث بالاسم أو الهاتف">
      <select id="srt">${optsHtml([['amt', 'الأكبر مبلغاً'], ['old', 'الأقدم ديناً'], ['pay', 'الأطول دون دفعة'], ['name', 'بالاسم']], sort)}</select></div>
    <div class="debts">${cards || `<div class="card empty">${all.length ? 'لا يوجد زبائن في هذا التصنيف' : '🎉 لا توجد ديون — كل الزبائن مسدّدون'}</div>`}</div>`;
  $('#q', view).oninput = e => { const s = normAr(e.target.value); $$('.debt', view).forEach(c => (c.style.display = c.dataset.name.includes(s) ? '' : 'none')); };
  $('#srt', view).onchange = e => go(`#/debts?f=${f}&s=${e.target.value}`);
  onAct(view, {
    pay: id => voucherForm(null, 'receipt', id, location.hash),
    wa: id => { const d = all.find(x => x.a.id === id); if (d) waSend(d.a, waDebtText(d)); },
    setup: id => { const a = acc(id); if (a) debtSetup(a); },
    add: id => addDebt(id),
    settle: id => settleDebt(id),
    export: () => exportDebts(),
  });
};
