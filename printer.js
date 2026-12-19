/* طباعة إيصال حراري (58/80 مم) عبر البلوتوث مباشرة من المتصفح
   يرسم الإيصال كصورة (لدعم العربي) ثم يرسلها للطابعة بأوامر ESC/POS */
'use strict';
const Receipt = (() => {
  const SERVICES = [
    '000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb',
    '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb', '0000ae3a-0000-1000-8000-00805f9b34fb',
    '0000ff12-0000-1000-8000-00805f9b34fb', '0000fff0-0000-1000-8000-00805f9b34fb',
    '0000ff80-0000-1000-8000-00805f9b34fb',
  ];
  const FONT = 'Tahoma,"Noto Sans Arabic","Noto Kufi Arabic",Arial,sans-serif';
  let dev = null, ch = null, chunk = 180;

  const paperW = () => (String(db.settings.paperWidth) === '58' ? 384 : 576);

  /* ---------- رسم الإيصال ---------- */
  // أرصدة الزبون: قبل الفاتورة، بعدها، وهلق
  // الزبون العام (زبون نقدي بلا حساب): ما إله حساب قديم ولا رصيد
  function balances(inv) {
    const a = acc(inv.party); if (!a || (typeof isWalkin === 'function' && isWalkin(a.id))) return null;
    const sign = a.type === 'asset' ? 1 : -1;
    const links = new Set(db.vouchers.filter(v => v.inv === inv.id).map(v => 'v-' + v.id));
    // الترتيب حسب التاريخ ثم وقت الإنشاء (مو حسب ترتيب القيود)
    const cr = e => { const d = e.src === 'invoice' ? db.invoices.find(x => x.id === e.ref) : e.src === 'voucher' ? db.vouchers.find(x => x.id === e.ref) : null; return d ? num(d.created) : 0; };
    const me = [inv.date, num(inv.created)];
    let before = 0, eff = 0;
    for (const e of engine().entries) {
      const d = e.lines.filter(l => l.acc === a.id).reduce((s, l) => s + (l.dr - l.cr) * sign, 0);
      if (!d) continue;
      if (e.id === 'inv-' + inv.id || links.has(e.id)) { eff += d; continue; }
      if (e.date < me[0] || (e.date === me[0] && cr(e) < me[1])) before += d;
    }
    return { before: r2(before), after: r2(before + eff), now: r2(partyBal(a)) };
  }
  // رصيد الزبون قبل السند وبعده (السند بمكانه حسب التاريخ ووقت الإنشاء — مش الرصيد هلق)
  function vBalances(v) {
    const a = acc(v.acc); if (!a || (typeof isWalkin === 'function' && isWalkin(a.id))) return null;
    const sign = a.type === 'asset' ? 1 : -1;
    const cr = e => { const d = e.src === 'invoice' ? db.invoices.find(x => x.id === e.ref) : e.src === 'voucher' ? db.vouchers.find(x => x.id === e.ref) : null; return d ? num(d.created) : 0; };
    let before = 0, eff = 0;
    for (const e of engine().entries) {
      const d = e.lines.filter(l => l.acc === a.id).reduce((x, l) => x + (l.dr - l.cr) * sign, 0);
      if (!d) continue;
      if (e.id === 'v-' + v.id) { eff += d; continue; }
      if (e.date < v.date || (e.date === v.date && cr(e) < num(v.created))) before += d;
    }
    return { before: r2(before), after: r2(before + eff) };
  }
  const paidFor = inv => db.vouchers.filter(v => v.inv === inv.id).reduce((s, v) => s + num(v.amount) * docRate(v), 0); // بالليرة

  function build(inv, opt) {
    const s = db.settings, t = invTotals(inv), sym = docSym(inv), a = acc(inv.party);
    // سعر المستهلك: من سطر الفاتورة، وإذا فاضي من بطاقة المادة
    const cpOf = l => num(l.cp) || num((db.items.find(x => x.id === l.item) || {}).consumerPrice);
    const hasCp = db.settings.receiptCp !== '0';
    const ops = [];
    const txt = (text, o = {}) => ops.push({ k: 't', text: String(text ?? ''), ...o });
    const pair = (l, r, o = {}) => ops.push({ k: 'p', l: String(l), r: String(r), ...o });
    const line = () => ops.push({ k: 'hr' });
    const gap = h => ops.push({ k: 'gap', h });
    const kindTxt = { sale: 'مبيع', purchase: 'شراء', saleReturn: 'مرتجع مبيع', purchaseReturn: 'مرتجع شراء' }[inv.type] || '';
    const tm = inv.created ? new Date(inv.created) : null;

    if (logoImg) ops.push({ k: 'img', img: logoImg, h: 130 });
    txt(s.company, { size: 30, bold: 1, align: 'c' });
    if (s.receiptHeader) txt(s.receiptHeader, { size: 20, align: 'c' });
    if (s.address) txt(s.address, { size: 20, align: 'c' });
    line();
    txt(`${kindTxt} - ${inv.pay === 'cash' ? 'نقدي' : 'آجل'}`, { size: 26, bold: 1, align: 'c' });
    line();
    txt(`رقم الفاتورة ${inv.no}`, { size: 26, bold: 1, align: 'c' });
    if (inv.rep) txt(`المندوب: ${inv.rep}`, { size: 22, bold: 1, align: 'c' });
    txt(`تاريخ الفاتورة: ${inv.date}`, { size: 22 });
    if (tm) txt(`وقت الفاتورة: ${tm.toTimeString().slice(0, 8)}`, { size: 22 });
    line();
    txt(`${['sale', 'saleReturn'].includes(inv.type) ? 'السيد' : 'المورد'} : ${a ? a.name : 'زبون عام'}`, { size: 26, bold: 1, align: 'c' });
    gap(6);
    const cols = hasCp
      ? [{ h: 'اسم المادة', w: 0.36 }, { h: 'العدد', w: 0.1 }, { h: 'الإفرادي', w: 0.18 }, { h: 'المستهلك', w: 0.17 }, { h: 'الإجمالي', w: 0.19 }]
      : [{ h: 'اسم المادة', w: 0.42 }, { h: 'العدد', w: 0.12 }, { h: 'الإفرادي', w: 0.22 }, { h: 'الإجمالي', w: 0.24 }];
    const rows = inv.lines.map(l => {
      const it = db.items.find(x => x.id === l.item) || {};
      const r = [(it.name || '') + (l.vn ? ` (${l.vn})` : ''), fmt(l.qty), fmt(l.price)];
      if (hasCp) r.push(cpOf(l) ? fmt(cpOf(l)) : '');
      r.push(fmt(num(l.qty) * num(l.price)));
      return r;
    });
    ops.push({ k: 'table', cols, rows, size: hasCp ? 20 : 22 });
    txt(`مجموع الكميات ${fmt(inv.lines.reduce((x, l) => x + num(l.qty), 0))}`, { size: 22 });
    line();
    // الحسابات بالترتيب: مجموع الفاتورة ← الحساب القديم ← كامل الحساب ← الدفعة ← رصيد الحساب الحالي
    const k = docRate(inv), netB = r2(t.net * k), sgn = ['sale', 'purchase'].includes(inv.type) ? 1 : -1;
    const paidB = inv.pay === 'cash' ? netB : opt && opt.paid != null ? r2(opt.paid) : paidFor(inv);
    // بوضع البيّاع ما منطلّع حساب الزبون (القديم والرصيد) بالإيصال
    // مراجعة فاتورة لسا ما انحفظت: الحساب القديم جاي من برّا، والرصيد = القديم + الفاتورة − الدفعة
    const B = typeof isSeller === 'function' && isSeller() ? null
      : opt && opt.before != null ? (a && !(typeof isWalkin === 'function' && isWalkin(a.id)) ? { before: r2(opt.before), after: r2(opt.before + (netB - paidB) * sgn) } : null)
      : balances(inv);
    // رمز العملة (ل.س) مع المبالغ: براس العمودين إذا في جديد وقديم، وإلا جنب كل مبلغ
    const cs = db.settings.currency || 'ل.س';
    const row = (label, v, o = {}) => ops.push({ k: 'tri', l: label, m: oldOn() ? fmt(v) : `${fmt(v)} ${cs}`, r: oldOn() ? oldAmt(v) : '', ...o });
    if (t.disc || t.add) {
      txt(`الإجمالي ${fmt(t.gross)}${t.disc ? ` — حسم ${fmt(t.disc)}` : ''}${t.add ? ` — إضافة ${fmt(t.add)}` : ''}${inv.addNote ? ` (${inv.addNote})` : ''}`, { size: 20 });
      // الحسم والإضافة بالعملة القديمة
      if (oldOn() && (t.disc || t.add)) txt(`بالقديم:${t.disc ? ` حسم ${oldAmt(t.disc * k)}` : ''}${t.disc && t.add ? ' —' : ''}${t.add ? ` إضافة ${oldAmt(t.add * k)}` : ''}`, { size: 20 });
    }
    if (oldOn()) ops.push({ k: 'tri', l: '', m: `جديد ${cs}`, r: `قديم ${cs}`, size: 20, head: 1 });
    row('مجموع الفاتورة', netB, { size: 24, bold: 1 });
    if (inv.cur === 'fx') txt(`(${fmt(t.net)} ${FX().sym} × ${fmt(inv.rate)})`, { size: 20 });
    if (B) {
      const kamel = r2(B.after + paidB * sgn);
      row('الحساب القديم', B.before, { size: 23 });
      row('كامل الحساب', kamel, { size: 24, bold: 1 });
      row('الدفعة', paidB, { size: 23 });
      ops.push({ k: 'hr' });
      row('رصيد الحساب الحالي', B.after, { size: 26, bold: 1, box: 1 });
    } else if (!(a && typeof isWalkin === 'function' && isWalkin(a.id))) { // الزبون العام: مجموع الفاتورة بس
      row('الدفعة', paidB, { size: 23 });
      // بلا حساب الزبون (موبايل المندوب): قديش باقي من هالفاتورة بس — عليه أو إله
      const rest = r2(netB - paidB);
      if (inv.type === 'sale' && a && Math.abs(rest) >= 0.01) {
        ops.push({ k: 'hr' });
        row(rest > 0 ? 'الباقي عليه من هذه الفاتورة' : 'الباقي له (زيادة دفعة)', Math.abs(rest), { size: 26, bold: 1, box: 1 });
      }
    }
    line();
    if (s.phone) txt(`عند وجود أي استفسار يرجى التواصل مع هذا الرقم: ${s.phone}`, { size: 20, align: 'c' });
    if (s.receiptFooter) { gap(8); txt(s.receiptFooter, { size: 22, bold: 1, align: 'c' }); }
    // ختم الشركة بآخر الفاتورة (كأنها مختومة)
    if (s.receiptStamp !== '0' && s.company && s.company !== 'اسم المنشأة') { gap(14); ops.push({ k: 'stamp', name: s.company, lines: String(s.receiptHeader || s.address || '').split(/\n/).map(t => t.trim()).filter(Boolean).slice(0, 4) }); }
    gap(10);
    const now = new Date();
    txt(`تاريخ الطباعة ${today()} ${now.toTimeString().slice(0, 8)}`, { size: 18, align: 'c' });
    gap(30);
    return render(ops, opt);
  }

  // سند قبض / دفع: المبلغ بالعملة الجديدة والقديمة دايماً — وبلا رصيد الزبون
  function buildVoucher(v, opt) {
    const s = db.settings, isR = v.type === 'receipt', a = acc(v.acc), cs = s.currency || 'ل.س';
    const ops = [];
    const txt = (text, o = {}) => ops.push({ k: 't', text: String(text ?? ''), ...o });
    const line = () => ops.push({ k: 'hr' });
    const gap = h => ops.push({ k: 'gap', h });
    const tm = v.created ? new Date(v.created) : null;
    const base = r2(num(v.amount) * docRate(v));
    if (logoImg) ops.push({ k: 'img', img: logoImg, h: 130 });
    txt(s.company, { size: 30, bold: 1, align: 'c' });
    if (s.receiptHeader) txt(s.receiptHeader, { size: 20, align: 'c' });
    if (s.address) txt(s.address, { size: 20, align: 'c' });
    line();
    txt(`${isR ? 'سند قبض' : 'سند دفع'} رقم ${v.no}`, { size: 28, bold: 1, align: 'c' });
    if (v.rep) txt(`المندوب: ${v.rep}`, { size: 22, bold: 1, align: 'c' });
    txt(`التاريخ: ${v.date}`, { size: 22 });
    if (tm) txt(`الوقت: ${tm.toTimeString().slice(0, 8)}`, { size: 22 });
    line();
    txt(`${isR ? 'استلمنا من السيد' : 'دفعنا إلى السيد'} : ${a ? a.name : ''}`, { size: 26, bold: 1, align: 'c' });
    gap(6);
    if (v.cur === 'fx') txt(`المبلغ: ${fmt(v.amount)} ${FX().sym} × ${fmt(v.rate)}`, { size: 22, align: 'c' });
    ops.push({ k: 'tri', l: '', m: `جديد ${cs}`, r: `قديم ${cs}`, size: 20, head: 1 });
    ops.push({ k: 'tri', l: 'المبلغ', m: fmt(base), r: fmt(base * oldF()), size: 26, bold: 1, box: 1 });
    gap(4);
    try { txt(moneyWords(v.amount, v), { size: 20, align: 'c' }); } catch (e) { /* */ }
    // حساب الزبون: قبل الدفعة وقديش باقي عليه بعدها (بوضع البيّاع ما منطلّع الأرصدة)
    const VB = typeof isSeller === 'function' && isSeller() ? null : vBalances(v);
    if (VB && (isUnder(a.id, 'customers') || isUnder(a.id, 'suppliers'))) {
      // الأرصدة بإشارة الحساب: موجب = عليه للزبون، وله للمورد
      const cust = a.type === 'asset', word = b => (Math.abs(b) < 0.001 ? 'الحساب مسدّد' : (b > 0) === cust ? 'الباقي عليه' : 'الباقي له');
      line();
      ops.push({ k: 'tri', l: 'الحساب قبل الدفعة', m: fmt(Math.abs(VB.before)), r: fmt(Math.abs(VB.before) * oldF()), size: 22 });
      ops.push({ k: 'tri', l: word(VB.after), m: fmt(Math.abs(VB.after)), r: fmt(Math.abs(VB.after) * oldF()), size: 26, bold: 1, box: 1 });
    }
    if (v.note) { line(); txt(`البيان: ${v.note}`, { size: 22 }); }
    line();
    gap(30);
    ops.push({ k: 'p', l: isR ? 'توقيع المستلم' : 'توقيع المحاسب', r: isR ? 'توقيع الدافع' : 'توقيع المستلم', size: 20 });
    gap(40);
    if (s.phone) txt(`عند وجود أي استفسار يرجى التواصل مع هذا الرقم: ${s.phone}`, { size: 20, align: 'c' });
    if (s.receiptStamp !== '0' && s.company && s.company !== 'اسم المنشأة') { gap(14); ops.push({ k: 'stamp', name: s.company, lines: String(s.receiptHeader || s.address || '').split(/\n/).map(t => t.trim()).filter(Boolean).slice(0, 4) }); }
    gap(10);
    const now = new Date();
    txt(`تاريخ الطباعة ${today()} ${now.toTimeString().slice(0, 8)}`, { size: 18, align: 'c' });
    gap(30);
    return render(ops, opt);
  }
  const isVoucher = d => !!d && !Array.isArray(d.lines) && 'acc' in d;
  const docName = d => (isVoucher(d) ? (d.type === 'receipt' ? 'سند القبض' : 'سند الدفع') : 'الفاتورة') + ' رقم ' + d.no;
  const make = (d, opt) => (isVoucher(d) ? buildVoucher(d, opt) : build(d, opt));
  // صورة الفاتورة/السند للواتساب: نفس الإيصال بعرض 80مم وبدقة مضاعفة (واضحة حتى بعد ما الواتساب يضغطها)
  async function picture(d) {
    await loadLogo();
    const c = make(d, { width: 576, scale: 2 });
    return new Promise(res => c.toBlob(res, 'image/png'));
  }
  // نفس الصورة بس كملف PDF (الواتساب ما بيضغطه): صفحة بعرض 80مم
  async function pdfDoc(d) {
    await loadLogo();
    return pdfBlob(make(d, { width: 576, scale: 2 }), { mm: 80, q: 0.95 });
  }

  // الشعار (من الإعدادات) يتحمّل مرة وحدة
  let logoImg = null, logoSrc = '';
  function loadLogo() {
    const src = db.settings.logo || '';
    if (src === logoSrc) return Promise.resolve();
    logoSrc = src; logoImg = null;
    if (!src) return Promise.resolve();
    return new Promise(ok => { const im = new Image(); im.onload = () => { logoImg = im; ok(); }; im.onerror = ok; im.src = src; });
  }

  // ختم: إطار مزدوج بزوايا مدوّرة ومايل شوي، وجواته اسم الشركة وسطور الختم
  function drawStamp(x, o, W, y, h, k) {
    const nameF = `bold ${Math.round(27 * k)}px ${FONT}`, lineF = `bold ${Math.round(18 * k)}px ${FONT}`;
    x.save(); x.direction = 'rtl'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = nameF; let tw = x.measureText(o.name).width;
    x.font = lineF; o.lines.forEach(t => { tw = Math.max(tw, x.measureText(t).width); });
    const bw = Math.min(W * 0.72, tw + 56 * k), bh = h - 60, cx = W / 2, cy = y + h / 2;
    x.translate(cx, cy); x.rotate(-0.09); // مايل شوي متل الختم الحقيقي
    const rr = (w, hh, r) => { x.beginPath(); x.moveTo(-w / 2 + r, -hh / 2); x.arcTo(w / 2, -hh / 2, w / 2, hh / 2, r); x.arcTo(w / 2, hh / 2, -w / 2, hh / 2, r); x.arcTo(-w / 2, hh / 2, -w / 2, -hh / 2, r); x.arcTo(-w / 2, -hh / 2, w / 2, -hh / 2, r); x.closePath(); x.stroke(); };
    x.strokeStyle = '#000'; x.fillStyle = '#000';
    x.lineWidth = 3; rr(bw, bh, 18 * k);
    x.lineWidth = 2; rr(bw - 12 * k, bh - 12 * k, 13 * k);
    const lh = 26 * k; let ty = -bh / 2 + 12 * k + 20 * k;
    x.font = nameF; x.fillText(o.name, 0, ty); ty += 19 * k;
    x.fillRect(-bw / 2 + 30 * k, ty, bw - 60 * k, 2); ty += 4 * k + lh / 2;
    o.lines.forEach(t => {
      let fs = Math.round(18 * k); x.font = `bold ${fs}px ${FONT}`;
      while (fs > 12 && x.measureText(t).width > bw - 40 * k) { fs--; x.font = `bold ${fs}px ${FONT}`; }
      x.fillText(t, 0, ty); ty += lh;
    });
    x.restore();
  }

  // opt.scale: دقة أعلى (للصورة على الواتساب) — نفس التصميم بس كل شي أوضح بـ scale مرات
  function render(ops, opt = {}) {
    const W = opt.width || paperW(), S = opt.scale || 1, P = 8, c = document.createElement('canvas'), x = c.getContext('2d');
    const scale = W / 576;
    const font = o => `${o.bold ? 'bold ' : ''}${Math.round((o.size || 24) * (W < 576 ? 0.82 : 1))}px ${FONT}`;
    const wrap = (text, o, max) => {
      x.font = font(o); const out = []; let cur = '';
      // كل سطر مكتوب لحاله (Enter) بيطلع سطر لحاله بالإيصال
      String(text).split(/\n/).forEach((para, pi) => {
        if (pi) { out.push(cur); cur = ''; }
        for (const w of para.trim().split(/\s+/)) { if (!w) continue; const tr = cur ? cur + ' ' + w : w; if (x.measureText(tr).width > max && cur) { out.push(cur); cur = w; } else cur = tr; }
      });
      out.push(cur); return out;
    };
    let H = P; const plan = [];
    for (const o of ops) {
      const sz = (o.size || 24) * (W < 576 ? 0.82 : 1), lh = Math.round(sz * 1.45);
      if (o.k === 't') { const ls = wrap(o.text, o, W - 2 * P); plan.push({ o, ls, y: H, lh }); H += ls.length * lh; }
      else if (o.k === 'p') { plan.push({ o, y: H, lh }); H += lh; }
      else if (o.k === 'tri') { plan.push({ o, y: H, lh }); H += lh + (o.box ? 14 : 2); }
      else if (o.k === 'hr') { plan.push({ o, y: H }); H += 18; }
      else if (o.k === 'img') { const h = Math.round(o.h * scale), w = Math.round(o.img.width * h / o.img.height); plan.push({ o, y: H, h, w: Math.min(w, W - 2 * P) }); H += h + 8; }
      else if (o.k === 'tri') {
        const yy = y + (o.box ? 6 : 0);
        if (o.box) { x.lineWidth = 2; x.strokeRect(P, y, W - 2 * P, lh + 10); }
        x.textAlign = 'right'; x.fillText(o.l, W - P - (o.box ? 6 : 0), yy);
        if (o.r) { x.textAlign = 'center'; x.fillText(o.m, W * 0.36, yy); x.fillText(o.r, W * 0.13, yy); }
        else { x.textAlign = 'left'; x.fillText(o.m, P + (o.box ? 6 : 0), yy); }
        if (o.head) { x.fillRect(P, yy + lh - 4, W - 2 * P, 1); }
      }
      else if (o.k === 'box') { plan.push({ o, y: H, lh }); H += lh + 16; }
      else if (o.k === 'stamp') { const k = W < 576 ? 0.82 : 1, h = Math.round((70 + o.lines.length * 26) * k) + 80; plan.push({ o, y: H, h, k }); H += h + 10; }
      else if (o.k === 'table') {
        const tw = W - 2 * P, cw = o.cols.map(cl => cl.w * tw), pad = 5;
        const rowsL = [o.cols.map(cl => [cl.h]), ...o.rows.map(r => r.map((v, i) => (i === 0 ? wrap(v, o, cw[i] - 2 * pad) : [v])))];
        const hs = rowsL.map(r => Math.max(...r.map(ls => ls.length)) * lh + 8);
        plan.push({ o, y: H, lh, cw, rowsL, hs, pad }); H += hs.reduce((a, b) => a + b, 0) + 6;
      } else H += o.h;
    }
    c.width = Math.round(W * S); c.height = Math.round((H + P) * S);
    x.setTransform(S, 0, 0, S, 0, 0);
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H + P); x.fillStyle = '#000'; x.strokeStyle = '#000'; x.textBaseline = 'top';
    for (const pl of plan) {
      const { o, y, lh } = pl;
      if (o.k === 'hr') { x.fillRect(P, y + 8, W - 2 * P, 2); continue; }
      if (o.k === 'img') { x.drawImage(o.img, (W - pl.w) / 2, y, pl.w, pl.h); continue; }
      if (o.k === 'stamp') { drawStamp(x, o, W, y, pl.h, pl.k); continue; }
      x.font = font(o); x.direction = 'rtl';
      if (o.k === 't') pl.ls.forEach((s, i) => { x.textAlign = o.align === 'c' ? 'center' : 'right'; x.fillText(s, o.align === 'c' ? W / 2 : W - P, y + i * lh); });
      else if (o.k === 'p') { x.textAlign = 'right'; x.fillText(o.l, W - P, y); x.textAlign = 'left'; x.fillText(o.r, P, y); }
      else if (o.k === 'tri') {
        const yy = y + (o.box ? 6 : 0);
        if (o.box) { x.lineWidth = 2; x.strokeRect(P, y, W - 2 * P, lh + 10); }
        x.textAlign = 'right'; x.fillText(o.l, W - P - (o.box ? 6 : 0), yy);
        if (o.r) { x.textAlign = 'center'; x.fillText(o.m, W * 0.36, yy); x.fillText(o.r, W * 0.13, yy); }
        else { x.textAlign = 'left'; x.fillText(o.m, P + (o.box ? 6 : 0), yy); }
        if (o.head) { x.fillRect(P, yy + lh - 4, W - 2 * P, 1); }
      }
      else if (o.k === 'box') { x.lineWidth = 2; x.strokeRect(P, y, W - 2 * P, lh + 10); x.textAlign = 'center'; x.fillText(o.text, W / 2, y + 6); }
      else if (o.k === 'table') {
        x.lineWidth = 2; let yy = y;
        pl.rowsL.forEach((r, ri) => {
          const h = pl.hs[ri]; let xr = W - P;
          if (ri === 0) { x.fillStyle = '#e8e8e8'; x.fillRect(P, yy, W - 2 * P, h); x.fillStyle = '#000'; }
          r.forEach((ls, ci) => {
            const w = pl.cw[ci];
            x.strokeRect(xr - w, yy, w, h);
            x.font = font({ ...o, bold: ri === 0 || ci === 0 ? 0 : 0 });
            ls.forEach((s, li) => {
              if (ci === 0 && ri > 0) { x.textAlign = 'right'; x.fillText(s, xr - pl.pad, yy + 4 + li * lh); }
              else { x.textAlign = 'center'; x.fillText(s, xr - w / 2, yy + 4 + li * lh); }
            });
            xr -= w;
          });
          yy += h;
        });
      }
    }
    return c;
  }

  /* ---------- تحويل لأوامر ESC/POS ---------- */
  // تحويل الصورة لأوامر ESC/POS — الأسطر البيضا ما منبعتها كصورة، منبعت «لفّ الورق» بس (أسرع بكتير)
  // الطباعة السريعة: كل سطرين بالصورة منبعتهن سطر واحد، والطابعة بتطبعه بطول مضاعف (نص البيانات = ضعف السرعة)
  const fastOn = () => db.settings.printFast !== '0';
  function escpos(c, fast = fastOn()) {
    const W = c.width, H0 = c.height, bw = W / 8, px = c.getContext('2d').getImageData(0, 0, W, H0).data;
    let rows = new Array(H0);
    for (let y = 0; y < H0; y++) {
      const r = new Uint8Array(bw);
      for (let xx = 0; xx < W; xx++) {
        const i = (y * W + xx) * 4;
        if (px[i + 3] > 0 && px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < 150) r[xx >> 3] |= 0x80 >> (xx & 7);
      }
      rows[y] = r;
    }
    if (fast) { // دمج كل سطرين (أي نقطة سودا بأي واحد منهن بتضل) — ما بيضيع ولا خط رفيع
      const m = []; for (let y = 0; y < H0; y += 2) { const a = rows[y], b = rows[y + 1]; if (b) for (let k = 0; k < bw; k++) a[k] |= b[k]; m.push(a); }
      rows = m;
    }
    const H = rows.length, blank = new Uint8Array(H), dots = fast ? 2 : 1;
    for (let y = 0; y < H; y++) blank[y] = rows[y].every(v => !v);
    const parts = [new Uint8Array([0x1b, 0x40])];
    const BAND = 128;
    let y = 0;
    while (y < H) {
      if (blank[y]) {
        let n = 0; while (y < H && blank[y]) { n++; y++; }
        n *= dots;
        while (n > 0) { const k = Math.min(255, n); parts.push(new Uint8Array([0x1b, 0x4a, k])); n -= k; } // ESC J n = لفّ n نقطة
        continue;
      }
      // كتلة أسطر فيها كتابة (منسمح بشوية أسطر بيضا جوّاها حتى ما نقطّع الكتابة)
      let e = y, gapRun = 0;
      while (e < H && e - y < BAND) { if (blank[e]) { if (gapRun >= 6) break; gapRun++; } else gapRun = 0; e++; }
      e = Math.max(y + 1, e - gapRun);
      const h = e - y, buf = new Uint8Array(8 + bw * h);
      buf.set([0x1d, 0x76, 0x30, fast ? 0x02 : 0x00, bw & 255, bw >> 8, h & 255, h >> 8]); // 2 = طول مضاعف
      for (let k = 0; k < h; k++) buf.set(rows[y + k], 8 + k * bw);
      parts.push(buf); y = e;
    }
    parts.push(new Uint8Array([0x1b, 0x64, 0x03]));
    const n = parts.reduce((s2, p) => s2 + p.length, 0), out = new Uint8Array(n);
    let o = 0; parts.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }

  /* ---------- البلوتوث ---------- */
  async function findChar(server) {
    const svcs = await server.getPrimaryServices();
    for (const sv of svcs) {
      for (const c of await sv.getCharacteristics()) if (c.properties.writeWithoutResponse || c.properties.write) return c;
    }
    throw new Error('ما لقيت قناة كتابة بالطابعة');
  }
  const wait = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms))]);
  let lastInfo = '';
  // الطابعة اللي سبق وأعطاها Chrome الإذن (بيحتاج إعداد web-bluetooth-new-permissions-backend)
  async function remembered() {
    if (!navigator.bluetooth || !navigator.bluetooth.getDevices) { lastInfo = 'nogd'; return null; }
    const id = localStorage.getItem('daftar-printer'), nm = localStorage.getItem('daftar-printer-name');
    try {
      const list = await navigator.bluetooth.getDevices();
      lastInfo = 'gd' + list.length;
      return list.find(d => d.id === id) || (nm && list.find(d => d.name === nm)) || list.find(d => /^XP/i.test(d.name || '')) || null;
    } catch (e) { lastInfo = 'gderr'; return null; }
  }
  // اتصال بالطابعة المعروفة بدون نافذة: محاولة مباشرة، وإذا ما زبط منستنى إشارتها (watchAdvertisements)
  async function quiet(d, ms, watch = true) {
    try { ch = await findChar(await wait(d.gatt.connect(), ms)); dev = d; return true; } catch (e) { /* */ }
    if (watch && d.watchAdvertisements) {
      try {
        const seen = new Promise(r => d.addEventListener('advertisementreceived', r, { once: true }));
        await d.watchAdvertisements();
        await wait(seen, ms);
        ch = await findChar(await wait(d.gatt.connect(), ms)); dev = d; return true;
      } catch (e) { /* */ }
    }
    ch = null; return false;
  }
  let warming = null;
  // بنتصل بالطابعة من قبل ما تكبس طباعة، حتى الكبسة تطبع دغري
  function warm() {
    if (ready() || warming || !localStorage.getItem('daftar-printer')) return warming;
    warming = (async () => { const d = dev || await remembered(); if (d) await quiet(d, 6000); warming = null; pill(); })();
    return warming;
  }
  const ready = () => !!(ch && dev && dev.gatt.connected);
  function pill() {
    const el = document.getElementById('prnPill'); if (!el) return;
    const known = !!localStorage.getItem('daftar-printer');
    el.textContent = ready() ? '🟢 الطابعة متصلة' : !navigator.bluetooth ? '' : !known ? '⚪ لا توجد طابعة محفوظة' : lastInfo === 'nogd' ? '🟡 تحتاج إلى اختيار في كل مرة (لم يعمل الإعداد)' : lastInfo === 'gd0' ? '🟡 لم يحفظ Chrome الإذن' : '⚪ الطابعة غير متصلة';
  }
  async function connect(pick) {
    if (!pick && ready()) return ch;
    if (!pick && warming) { await warming; if (ready()) return ch; }
    // ضمن نفس الجلسة: الطابعة معروفة، منرجع نتصل فيها بسرعة
    if (!pick && dev && await quiet(dev, 2500, false)) return ch;
    const nm = localStorage.getItem('daftar-printer-name');
    const opts = !pick && nm ? { filters: [{ name: nm }], optionalServices: SERVICES } : { acceptAllDevices: true, optionalServices: SERVICES };
    dev = await navigator.bluetooth.requestDevice(opts);
    localStorage.setItem('daftar-printer', dev.id);
    if (dev.name) localStorage.setItem('daftar-printer-name', dev.name);
    const server = await dev.gatt.connect();
    ch = await findChar(server);
    dev.addEventListener('gattserverdisconnected', () => { ch = null; pill(); });
    pill();
    return ch;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function send(data, onProg) {
    const c = ch, noResp = c.properties.writeWithoutResponse && c.writeValueWithoutResponse;
    let size = chunk; // كل طباعة بتبلّش بالحجم الطبيعي (ما بيضل صغير للأبد إذا فشلت مرة)
    for (let i = 0; i < data.length;) {
      const part = data.slice(i, i + size);
      try {
        if (noResp) await c.writeValueWithoutResponse(part); else await c.writeValue(part);
      } catch (e) {
        if (size > 20) { size = size > 100 ? 100 : 20; await sleep(30); continue; }
        throw e;
      }
      i += part.length;
      if (noResp) await sleep(Math.max(5, Math.round(part.length / 24))); // ~24 كيلوبايت بالثانية: أسرع وما بيطفّح ذاكرة الطابعة
      onProg && onProg(i / data.length);
    }
  }

  /* ---------- RawBT (تطبيق أندرويد وسيط للطابعات الحرارية) ---------- */
  function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function rawbt(canvas) {
    const data = b64(escpos(canvas));
    location.href = 'intent:base64,' + data + '#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';
  }
  /* ---------- طباعة النظام (خدمة طباعة أندرويد) بمقاس الإيصال ---------- */
  function sysPrint(canvas) {
    const mm = String(db.settings.paperWidth) === '58' ? 58 : 80;
    const st = document.createElement('style');
    st.textContent = `@media print{@page{size:${mm}mm auto;margin:0}.pdoc-rc{width:${mm}mm}.pdoc-rc img{width:100%;display:block}}`;
    document.head.appendChild(st);
    $('#print').innerHTML = `<div class="pdoc-rc"><img src="${canvas.toDataURL('image/png')}"></div>`;
    const done = () => { st.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 150);
  }

  /* ---------- PDF بحجم A4 للواتساب (متل فواتير برامج المحاسبة): رأس فيه بيانات الفاتورة والشعار والشركة،
     بعدين الحساب، وجدول المواد — وإذا طالت الفاتورة بتصير أكتر من صفحة (ورأس الجدول بيتكرر) ---------- */
  const A4W = 1240, A4H = 1754, AM = 64; // بكسل (١٥٠ نقطة بالإنش) والهامش
  const PEACH = '#fbe8da', GRAY = '#ececec';
  const docKind = d => (isVoucher(d) ? (d.type === 'receipt' ? 'سند قبض' : 'سند دفع') : (INV_TYPES[d.type] || 'فاتورة'));
  // اسم الملف متل: «فاتورة مبيع [23658] محمد مال أبو الزين.pdf»
  function pdfName(d) {
    const a = acc(isVoucher(d) ? d.acc : d.party);
    const nm = a && !(typeof isWalkin === 'function' && isWalkin(a.id)) ? ' ' + a.name : '';
    return `${docKind(d)} [${d.no}]${nm}`.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
  }
  function a4Pages(d) {
    const s = db.settings, isV = isVoucher(d), a = acc(isV ? d.acc : d.party), cs = s.currency || 'ل.س';
    const walk = !a || (typeof isWalkin === 'function' && isWalkin(a.id));
    const L = AM, R = A4W - AM, TW = R - L, BOT = A4H - AM - 60;
    const pages = []; let x, y;
    const F = (sz, b) => `${b ? 'bold ' : ''}${sz}px ${FONT}`;
    const newPage = () => {
      const c = document.createElement('canvas'); c.width = A4W; c.height = A4H; x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, A4W, A4H); x.fillStyle = '#000'; x.strokeStyle = '#000';
      x.textBaseline = 'middle'; x.direction = 'rtl'; x.lineWidth = 1.5; pages.push(c); y = AM;
    };
    // نص بسطر واحد، وإذا ما وسع بيصغر الخط شوي وبعدين بيتقص بـ «…»
    const T = (str, xx, yy, o = {}) => {
      let t = String(str ?? ''), sz = o.size || 24; const max = o.max || 1e9;
      x.font = F(sz, o.bold); while (sz > (o.size || 24) * 0.75 && x.measureText(t).width > max) x.font = F(--sz, o.bold);
      if (x.measureText(t).width > max) { while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); t += '…'; }
      x.textAlign = o.align || 'right'; x.fillStyle = o.color || '#000'; x.fillText(t, xx, yy); x.fillStyle = '#000';
    };
    const wrap = (str, max, sz, b) => {
      x.font = F(sz, b); const out = [];
      String(str ?? '').split(/\n/).forEach(para => {
        let cur = '';
        for (const w of para.trim().split(/\s+/)) { if (!w) continue; const tr = cur ? cur + ' ' + w : w; if (x.measureText(tr).width > max && cur) { out.push(cur); cur = w; } else cur = tr; }
        out.push(cur);
      });
      return out.length ? out : [''];
    };
    const box = (x0, y0, w, h, fill) => { if (fill) { x.fillStyle = fill; x.fillRect(x0, y0, w, h); x.fillStyle = '#000'; } x.strokeRect(x0, y0, w, h); };

    /* الرأس: يمين = جدول (التاريخ، التوقيت، الرقم، العملة) — النص = الشعار — يسار = الشركة */
    const tm = d.created ? new Date(d.created) : null;
    const info = [['التاريخ', d.date], ['التوقيت', tm ? tm.toTimeString().slice(0, 8) : ''], [isV ? 'رقم السند' : 'رقم الفاتورة', d.no], ['العملة', docCurName(d)]];
    if (d.rep) info.push(['المندوب', d.rep]);
    const head = () => {
      const rh = 44, lw = 150, vw = 270, hH = Math.max(info.length * rh, 200);
      info.forEach(([k, v], i) => {
        const yy = y + i * rh;
        box(R - lw, yy, lw, rh, PEACH); box(R - lw - vw, yy, vw, rh);
        T(k, R - 12, yy + rh / 2, { size: 22, bold: 1, max: lw - 20 });
        T(v, R - lw - 12, yy + rh / 2, { size: 23, max: vw - 24 });
      });
      // الشركة باليسار
      const cw = 400; box(L, y, cw, hH, PEACH);
      const cl = [[s.company, 30, 1], ...String(s.receiptHeader || '').split(/\n/).map(t => [t, 21, 0]), [s.address, 21, 0], [s.phone ? 'هاتف: ' + s.phone : '', 21, 0]].filter(r => String(r[0] || '').trim());
      let cy = y + 30;
      cl.forEach(([t, sz, b]) => wrap(t, cw - 30, sz, b).forEach(ln => { if (cy < y + hH - 10) T(ln, L + cw - 15, cy, { size: sz, bold: b, max: cw - 30 }); cy += sz * 1.45; }));
      // الشعار بالنص
      const midL = L + cw + 20, midR = R - lw - vw - 20, mw = midR - midL;
      if (logoImg && mw > 40) {
        const h = Math.min(hH - 20, 180), w = Math.min(mw, logoImg.width * h / logoImg.height), hh = logoImg.height * w / logoImg.width;
        x.drawImage(logoImg, midL + (mw - w) / 2, y + (hH - hh) / 2, w, hh);
      }
      y += hH + 26;
    };
    // عنوان بالنص بين خطين: «مبيع - آجل» / «سند قبض»
    const title = str => {
      x.font = F(32, 1); const tw = x.measureText(str).width;
      x.fillRect(L, y + 24, (TW - tw) / 2 - 24, 2); x.fillRect(R - (TW - tw) / 2 + 24, y + 24, (TW - tw) / 2 - 24, 2);
      T(str, A4W / 2, y + 24, { size: 32, bold: 1, align: 'center' }); y += 66;
    };
    // بيانات الحساب: الاسم والعنوان يمين، والموبايل يسار
    const party = () => {
      const rh = 46, lw = 160, half = TW / 2;
      const nameLbl = isV ? (d.type === 'receipt' ? 'استلمنا من' : 'دفعنا إلى') : 'اسم الحساب';
      const rows = [[nameLbl, walk ? (isV ? '' : 'زبون عام') : a.name, 'رقم الموبايل', walk ? '' : (a.phone || '')]];
      if (!walk && a.address) rows.push(['العنوان', a.address, '', '']);
      rows.forEach(([k1, v1, k2, v2]) => {
        box(R - lw, y, lw, rh, PEACH); box(L + half, y, half - lw, rh);
        T(k1, R - 12, y + rh / 2, { size: 22, bold: 1, max: lw - 20 }); T(v1, R - lw - 12, y + rh / 2, { size: 25, bold: 1, max: half - lw - 24 });
        if (k2) {
          box(L + half - lw - 20, y, lw, rh, PEACH); box(L, y, half - lw - 20, rh);
          T(k2, L + half - 32, y + rh / 2, { size: 22, bold: 1, max: lw - 20 }); T(v2, L + half - lw - 32, y + rh / 2, { size: 24, max: half - lw - 44 });
        }
        y += rh;
      });
      y += 24;
    };
    // قبل ما نرسم شي طوله h: إذا ما في محل بهالصفحة منفتح صفحة جديدة (ومنعيد رأس الجدول إذا لزم)
    const room = (h, again) => { if (y + h <= BOT) return false; newPage(); T(`تابع — ${docKind(d)} رقم ${d.no}`, R, y + 16, { size: 22, bold: 1 }); y += 50; if (again) again(); return true; };

    // جدول المبالغ (يسار): البيان | المبلغ | (بالقديم)
    const money = (rows, x0, w) => {
      const rh = 46, old = oldOn(), lw = old ? w * 0.42 : w * 0.55, vw = old ? (w - lw) / 2 : w - lw;
      if (old) { room(rh); box(x0 + w - lw, y, lw, rh, GRAY); box(x0 + vw, y, vw, rh, GRAY); box(x0, y, vw, rh, GRAY); T(`جديد ${cs}`, x0 + vw * 1.5, y + rh / 2, { size: 21, bold: 1, align: 'center' }); T(`قديم ${cs}`, x0 + vw / 2, y + rh / 2, { size: 21, bold: 1, align: 'center' }); y += rh; }
      rows.forEach(r => {
        if (!r) return; room(rh);
        const [k, v, o = {}] = r, fill = o.hi ? PEACH : null;
        box(x0 + w - lw, y, lw, rh, fill || '#fafafa'); T(k, x0 + w - 12, y + rh / 2, { size: 22, bold: o.bold, max: lw - 20 });
        if (old && o.base != null) { box(x0 + vw, y, vw, rh, fill); box(x0, y, vw, rh, fill); T(fmt(v), x0 + vw * 1.5, y + rh / 2, { size: 24, bold: o.bold, align: 'center', max: vw - 16 }); T(oldAmt(o.base), x0 + vw / 2, y + rh / 2, { size: 24, bold: o.bold, align: 'center', max: vw - 16 }); }
        else { box(x0, y, old ? vw * 2 : vw, rh, fill); T(typeof v === 'number' ? `${fmt(v)} ${o.sym || (old ? '' : cs)}`.trim() : v, x0 + (old ? vw : vw / 2), y + rh / 2, { size: 24, bold: o.bold, align: 'center', max: (old ? vw * 2 : vw) - 16 }); }
        y += rh;
      });
    };
    const tail = (signs) => {
      if (d.note) { const ls = wrap('ملاحظات: ' + d.note, TW, 22); room(ls.length * 34 + 10); ls.forEach(l => { T(l, R, y + 16, { size: 22 }); y += 34; }); y += 10; }
      const stamp = s.receiptStamp !== '0' && s.company && s.company !== 'اسم المنشأة';
      const sl = String(s.receiptHeader || s.address || '').split(/\n/).map(t => t.trim()).filter(Boolean).slice(0, 4);
      const sh = stamp ? Math.round(70 + sl.length * 26) + 80 : 0;
      room(Math.max(90, sh) + 20);
      y += 20;
      T(signs[0], R - 120, y + 16, { size: 24, bold: 1, align: 'center' }); T(signs[1], L + 120, y + 16, { size: 24, bold: 1, align: 'center' });
      x.fillRect(R - 230, y + 80, 220, 1.5); x.fillRect(L + 10, y + 80, 220, 1.5);
      if (stamp) { x.save(); x.translate(A4W / 2 - 300, y - 10); drawStamp(x, { name: s.company, lines: sl }, 600, 0, sh, 1); x.restore(); }
      y += Math.max(100, sh);
      if (s.receiptFooter) { room(40); T(s.receiptFooter, A4W / 2, y + 16, { size: 22, bold: 1, align: 'center', max: TW }); y += 40; }
    };

    newPage(); head();
    if (isV) {
      const base = r2(num(d.amount) * docRate(d));
      title(d.type === 'receipt' ? 'سند قبض' : 'سند دفع'); party();
      const rows = [['المبلغ', num(d.amount), { bold: 1, hi: 1, base, sym: docSym(d) }]];
      if (d.cur === 'fx') rows.push(['سعر الصرف', fmt(d.rate)], ['المعادل', base, { base }]);
      const VB = typeof isSeller === 'function' && isSeller() ? null : vBalances(d);
      if (VB && (isUnder(a.id, 'customers') || isUnder(a.id, 'suppliers'))) {
        const cust = a.type === 'asset', word = b => (Math.abs(b) < 0.001 ? 'الحساب مسدّد' : (b > 0) === cust ? 'الباقي عليكم' : 'الباقي لكم');
        rows.push(['الحساب قبل الدفعة', Math.abs(VB.before), { base: Math.abs(VB.before) }], [word(VB.after), Math.abs(VB.after), { bold: 1, hi: 1, base: Math.abs(VB.after) }]);
      }
      money(rows, L, TW);
      y += 14; try { const ls = wrap(moneyWords(d.amount, d), TW, 23, 1); ls.forEach(l => { T(l, R, y + 16, { size: 23, bold: 1 }); y += 36; }); } catch (e) { /* */ }
      tail(d.type === 'receipt' ? ['توقيع المستلم', 'توقيع الدافع'] : ['توقيع المحاسب', 'توقيع المستلم']);
    } else {
      const inv = d, t = invTotals(inv), k = docRate(inv);
      title(`${{ sale: 'مبيع', purchase: 'شراء', saleReturn: 'مرتجع مبيع', purchaseReturn: 'مرتجع شراء' }[inv.type] || ''} - ${inv.pay === 'cash' ? 'نقدي' : 'آجل'}`);
      party();
      // جدول المواد
      const hasCp = s.receiptCp !== '0';
      const cols = [['#', 60], ['المادة', 0], ['الوحدة', 110], ['الكمية', 110], ['السعر', 160], ...(hasCp ? [['سعر المستهلك', 160]] : []), ['الإجمالي', 190]];
      const fixed = cols.reduce((a2, c2) => a2 + c2[1], 0); cols[1][1] = TW - fixed;
      const thead = () => { let xr = R; cols.forEach(([h, w]) => { box(xr - w, y, w, 48, GRAY); T(h, xr - w / 2, y + 24, { size: 22, bold: 1, align: 'center', max: w - 10 }); xr -= w; }); y += 48; };
      thead();
      inv.lines.forEach((l, i) => {
        const it = db.items.find(z => z.id === l.item) || {}, cp = num(l.cp) || num(it.consumerPrice);
        const cells = [String(i + 1), lineName(l, it), it.unit || '', fmt(l.qty), fmt(l.price), ...(hasCp ? [cp ? fmt(cp) : ''] : []), fmt(num(l.qty) * num(l.price))];
        const nl = wrap(cells[1], cols[1][1] - 20, 23), rh = Math.max(46, nl.length * 32 + 14);
        room(rh, thead);
        let xr = R;
        cols.forEach(([, w], ci) => {
          box(xr - w, y, w, rh, i % 2 ? '#fbfbfb' : null);
          if (ci === 1) nl.forEach((ln, li) => T(ln, xr - 10, y + 7 + 16 + li * 32, { size: 23 }));
          else T(cells[ci], xr - w / 2, y + rh / 2, { size: 23, align: 'center', max: w - 10, bold: ci === cols.length - 1 });
          xr -= w;
        });
        y += rh;
      });
      room(46); T(`عدد المواد: ${inv.lines.length}    مجموع الكميات: ${fmt(inv.lines.reduce((z, l) => z + num(l.qty), 0))}`, R, y + 26, { size: 22, bold: 1 }); y += 60;
      // المبالغ (نفس ترتيب الإيصال): مجموع الفاتورة ← القديم ← كامل الحساب ← الدفعة ← الرصيد الحالي
      const netB = r2(t.net * k), sgn = ['sale', 'purchase'].includes(inv.type) ? 1 : -1;
      const paidB = inv.pay === 'cash' ? netB : paidFor(inv);
      const B = typeof isSeller === 'function' && isSeller() ? null : balances(inv);
      const rows = [];
      if (t.disc || t.add) {
        rows.push(['الإجمالي', t.gross, { base: r2(t.gross * k), sym: docSym(inv) }]);
        if (t.disc) rows.push(['الحسم', t.disc, { base: r2(t.disc * k), sym: docSym(inv) }]);
        if (t.add) rows.push([`إضافة${inv.addNote ? ' (' + inv.addNote + ')' : ''}`, t.add, { base: r2(t.add * k), sym: docSym(inv) }]);
      }
      if (inv.cur === 'fx') rows.push([`الصافي (${docSym(inv)})`, `${fmt(t.net)} × ${fmt(inv.rate)}`]);
      rows.push(['مجموع الفاتورة', netB, { bold: 1, base: netB }]);
      if (B) {
        rows.push(['الحساب القديم', B.before, { base: B.before }], ['كامل الحساب', r2(B.after + paidB * sgn), { bold: 1, base: r2(B.after + paidB * sgn) }],
          ['الدفعة', paidB, { base: paidB }], ['رصيد الحساب الحالي', B.after, { bold: 1, hi: 1, base: B.after }]);
      } else if (!walk) {
        rows.push(['الدفعة', paidB, { base: paidB }]);
        const rest = r2(netB - paidB);
        if (inv.type === 'sale' && Math.abs(rest) >= 0.01) rows.push([rest > 0 ? 'الباقي عليكم من هذه الفاتورة' : 'الباقي لكم (زيادة دفعة)', Math.abs(rest), { bold: 1, hi: 1, base: Math.abs(rest) }]);
      }
      const y0 = y, mw = Math.min(640, TW * 0.58);
      money(rows, L, mw);
      // المبلغ كتابةً يمين جدول المبالغ (إذا لسا بنفس الصفحة)
      try {
        const ls = wrap(moneyWords(t.net, inv), TW - mw - 40, 22, 1);
        if (y > y0 && pages.length && y0 + ls.length * 34 < BOT) { let yy = y0; ls.forEach(l => { T(l, R, yy + 20, { size: 22, bold: 1 }); yy += 34; }); y = Math.max(y, yy); }
      } catch (e) { /* */ }
      y += 20;
      tail(['توقيع المستلم', 'توقيع المحاسب']);
    }
    // تذييل كل صفحة: تاريخ الطباعة، رقم التواصل، ورقم الصفحة
    const now = new Date();
    pages.forEach((c, i) => {
      x = c.getContext('2d'); x.direction = 'rtl'; x.textBaseline = 'middle';
      x.fillStyle = '#000'; x.fillRect(L, A4H - AM - 40, TW, 1.5);
      T(s.phone ? `للاستفسار: ${s.phone}` : s.company, R, A4H - AM - 12, { size: 19, max: TW / 2 });
      T(`تاريخ الطباعة ${today()} ${now.toTimeString().slice(0, 5)}`, A4W / 2, A4H - AM - 12, { size: 19, align: 'center' });
      T(`صفحة ${i + 1} من ${pages.length}`, L, A4H - AM - 12, { size: 19, align: 'left' });
    });
    return pages;
  }
  async function pdfA4(d) {
    await loadLogo();
    return pdfBlob(a4Pages(d), { wmm: 210, hmm: 297, q: 0.9 });
  }

  /* ---------- كشف ديون الزبائن (A4) للواتساب و Drive: كل المديونين بجدول، ورأس الجدول بيتكرر بكل صفحة ----------
     list: [{ a: حساب الزبون, bal, age, lastPay }] (من debtors) */
  function debtsPages(list) {
    const s = db.settings, cs = s.currency || 'ل.س';
    const L = AM, R = A4W - AM, TW = R - L, BOT = A4H - AM - 60, rh = 44;
    const total = r2(list.reduce((t, d) => t + d.bal, 0));
    const pages = []; let x, y;
    const F = (sz, b) => `${b ? 'bold ' : ''}${sz}px ${FONT}`;
    const newPage = () => {
      const c = document.createElement('canvas'); c.width = A4W; c.height = A4H; x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, A4W, A4H); x.fillStyle = '#000'; x.strokeStyle = '#000';
      x.textBaseline = 'middle'; x.direction = 'rtl'; x.lineWidth = 1.5; pages.push(c); y = AM;
    };
    // نص بسطر واحد (بيصغر شوي وبعدين بيتقص بـ «…» إذا ما وسع) — dir: 'ltr' لأرقام الهواتف حتى ما تنقلب
    const T = (str, xx, yy, o = {}) => {
      let t = String(str ?? ''), sz = o.size || 22; const max = o.max || 1e9;
      x.font = F(sz, o.bold); while (sz > (o.size || 22) * 0.75 && x.measureText(t).width > max) x.font = F(--sz, o.bold);
      if (x.measureText(t).width > max) { while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); t += '…'; }
      x.direction = o.dir || 'rtl'; x.textAlign = o.align || 'right'; x.fillStyle = o.color || '#000';
      x.fillText(t, xx, yy); x.fillStyle = '#000'; x.direction = 'rtl';
    };
    // الأعمدة من اليمين لليسار (مجموع العروض = عرض الصفحة)
    const cols = [['#', 64], ['الزبون', 390], ['الهاتف', 230], [`الدين (${cs})`, 190], ['عمر الدين', 112], ['آخر دفعة', 126]];
    const row = (vals, o = {}) => {
      let xr = R;
      if (o.fill) { x.fillStyle = o.fill; x.fillRect(L, y, TW, rh); x.fillStyle = '#000'; }
      cols.forEach(([, w], i) => {
        x.strokeRect(xr - w, y, w, rh);
        T(vals[i], xr - 12, y + rh / 2, { size: o.size || 22, bold: o.bold || (i === 3 && !o.head), max: w - 22, dir: i === 2 && !o.head ? 'ltr' : 'rtl' });
        xr -= w;
      });
      y += rh;
    };
    const thead = () => row(cols.map(c => c[0]), { fill: PEACH, bold: 1, head: 1 });
    // الرأس: الشركة يمين، والتاريخ والشعار يسار، وبعدين العنوان والملخّص
    const header = () => {
      let cy = y + 22;
      T(s.company, R, cy, { size: 34, bold: 1, max: TW * 0.62 }); cy += 48;
      [s.address, s.phone ? 'هاتف: ' + s.phone : ''].filter(t => String(t || '').trim()).forEach(t => { T(t, R, cy, { size: 22, max: TW * 0.62 }); cy += 34; });
      T(`بتاريخ: ${today()}`, L, y + 22, { size: 22, align: 'left' });
      let ly = y + 50;
      if (logoImg) { const h = 100, w = Math.min(220, logoImg.width * h / logoImg.height), hh = logoImg.height * w / logoImg.width; x.drawImage(logoImg, L, ly, w, hh); ly += hh; }
      y = Math.max(cy, ly) + 12;
      x.fillRect(L, y, TW, 2); y += 40;
      T('كشف ديون الزبائن', A4W / 2, y, { size: 34, bold: 1, align: 'center' }); y += 52;
      T(`عدد الزبائن المدينين: ${list.length} — إجمالي الديون: ${fmt(total)} ${cs}`, A4W / 2, y, { size: 24, bold: 1, align: 'center', max: TW }); y += 44;
    };
    const more = () => { newPage(); T('تابع — كشف ديون الزبائن', R, y + 16, { size: 22, bold: 1 }); y += 50; thead(); };
    newPage(); header(); thead();
    list.forEach((d, i) => {
      if (y + rh > BOT) more();
      row([i + 1, d.a.name, d.a.phone || '', fmt(d.bal), d.age ? `${d.age} يوم` : 'من اليوم', d.lastPay || 'لم يدفع'], { fill: i % 2 ? '#f5f5f5' : '' });
    });
    if (y + rh > BOT) more();
    row(['', 'الإجمالي', '', fmt(total), '', ''], { fill: GRAY, bold: 1, size: 24 });
    // تذييل كل صفحة: للاستفسار، تاريخ الطباعة، ورقم الصفحة
    const now = new Date();
    pages.forEach((c, i) => {
      x = c.getContext('2d'); x.direction = 'rtl'; x.textBaseline = 'middle';
      x.fillStyle = '#000'; x.fillRect(L, A4H - AM - 40, TW, 1.5);
      T(s.phone ? `للاستفسار: ${s.phone}` : s.company, R, A4H - AM - 12, { size: 19, max: TW / 2 });
      T(`تاريخ الطباعة ${today()} ${now.toTimeString().slice(0, 5)}`, A4W / 2, A4H - AM - 12, { size: 19, align: 'center' });
      T(`صفحة ${i + 1} من ${pages.length}`, L, A4H - AM - 12, { size: 19, align: 'left' });
    });
    return pages;
  }
  async function debtsPdf(list) {
    await loadLogo();
    return pdfBlob(debtsPages(list), { wmm: 210, hmm: 297, q: 0.9 });
  }

  /* ---------- PDF: صفحة وحدة بعرض ورق الإيصال، فيها صورة الإيصال (بلا مكتبات وبيشتغل بلا نت) ---------- */
  // canvas: صورة وحدة (صفحة بعرض ورق الإيصال) — أو مصفوفة صور، كل وحدة صفحة (o.wmm × o.hmm، متل A4)
  function pdfBlob(canvas, o = {}) {
    const list = Array.isArray(canvas) ? canvas : [canvas], n = list.length;
    const mm = o.wmm || o.mm || (String(db.settings.paperWidth) === '58' ? 58 : 80);
    const W = mm * 72 / 25.4; // بالنقاط
    const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
    const add = d => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); len += u.length; };
    const obj = (k, body, stream) => {
      offs[k] = len; add(`${k} 0 obj\n${body}\n`);
      if (stream) { add('stream\n'); add(stream); add('\nendstream\n'); }
      add('endobj\n');
    };
    const f = v => v.toFixed(2);
    add('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    // كل صفحة ٣ أغراض: الصفحة، الصورة، والمحتوى
    obj(2, `<< /Type /Pages /Kids [${list.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${n} >>`);
    list.forEach((cv, i) => {
      const H = o.hmm ? o.hmm * 72 / 25.4 : W * cv.height / cv.width, p = 3 + i * 3;
      // خلفية بيضا (الـ JPEG ما بيدعم الشفافية)
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(cv, 0, 0);
      const bin = atob(c.toDataURL('image/jpeg', o.q || 0.92).split(',')[1]);
      const img = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) img[j] = bin.charCodeAt(j);
      const content = `q ${f(W)} 0 0 ${f(H)} 0 0 cm /Im0 Do Q`;
      obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Resources << /XObject << /Im0 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`);
      obj(p + 1, `<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>`, img);
      obj(p + 2, `<< /Length ${content.length} >>`, content);
    });
    const xref = len, cnt = 3 + n * 3;
    add(`xref\n0 ${cnt}\n0000000000 65535 f \n${Array.from({ length: cnt - 1 }, (_, i) => String(offs[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${cnt} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function shareFile(blob, name) {
    const f = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { /* انلغت */ } return; }
    const u = URL.createObjectURL(blob), el = document.createElement('a'); el.href = u; el.download = name; el.click(); setTimeout(() => URL.revokeObjectURL(u), 3000);
  }

  /* ---------- الواجهة ---------- */
  async function open(inv) {
    await loadLogo();
    const canvas = make(inv), isV = isVoucher(inv);
    const hasBT = !!(navigator.bluetooth);
    modal('🧾 إيصال حراري', `
      <div class="rc-prev"></div>
      <div class="rc-ways">
        <button type="button" class="btn pri" id="rcRaw">📲 طباعة عبر تطبيق RawBT <small>(الأضمن)</small></button>
        ${hasBT ? '<button type="button" class="btn" id="rcBt">🔵 بلوتوث مباشر من المتصفح</button>' : ''}
        <button type="button" class="btn" id="rcSys">🖨 طباعة أندرويد</button>
        <button type="button" class="btn" id="rcShare">📤 مشاركة كصورة</button>
        <button type="button" class="btn" id="rcPdf">📄 مشاركة PDF</button>
        ${hasBT ? '<button type="button" class="btn" id="rcPick" style="font-size:13px">🔄 اختيار طابعة بلوتوث أخرى</button>' : ''}
      </div>
      <p class="muted" id="rcMsg" style="margin:8px 0 0">في المرة الأولى: ثبّت تطبيق <b>RawBT</b> من Play Store، وافتحه واختر طابعتك من الإعدادات، ثم عد واضغط «طباعة عبر RawBT».</p>`);
    const d = $('#dlg'), msg = $('#rcMsg', d);
    canvas.style.cssText = 'width:100%;max-width:320px;display:block;margin:auto;border:1px solid #ddd';
    $('.rc-prev', d).appendChild(canvas);
    const go = async pick => {
      const btns = $$('#rcBt,#rcPick', d); btns.forEach(b => (b.disabled = true));
      try {
        msg.textContent = 'جارٍ الاتصال بالطابعة…';
        await connect(pick);
        msg.textContent = 'جارٍ الطباعة… 0%';
        await send(escpos(canvas), p => (msg.textContent = `جارٍ الطباعة… ${Math.round(p * 100)}%`));
        msg.textContent = '✅ تمت الطباعة'; toast('✅ تمت طباعة ' + docName(inv));
        // بعد الطباعة منرجع لقائمة الفواتير
        setTimeout(() => { try { d.close(); } catch (e2) { /* */ } if (!isV) location.hash = '#/invoices'; }, 600);
      } catch (e) {
        if (e && e.name === 'NotFoundError') msg.textContent = 'ما اخترت طابعة.';
        else { msg.textContent = '❌ تعذّرت الطباعة: ' + (e && e.message || e); ch = null; }
      }
      btns.forEach(b => (b.disabled = false));
    };
    $('#rcRaw', d).onclick = () => { msg.textContent = 'جارٍ فتح RawBT… إذا لم يُفتح، تأكد من أنه مثبّت.'; rawbt(canvas); };
    $('#rcSys', d).onclick = () => sysPrint(canvas);
    const bt = $('#rcBt', d); if (bt) bt.onclick = () => go(false);
    const pk = $('#rcPick', d); if (pk) pk.onclick = () => { dev = null; ch = null; go(true); };
    // «مشاركة PDF»: نفس ملف الواتساب — صفحة A4 واسمه «فاتورة مبيع [رقم] اسم الزبون.pdf»
    $('#rcPdf', d).onclick = async () => { try { toast('📄 جارٍ تجهيز ملف PDF…'); shareFile(await pdfA4(inv), pdfName(inv)); } catch (e) { toast('تعذّر إنشاء ملف PDF: ' + (e && e.message || e), 1); } };
    $('#rcShare', d).onclick = () => canvas.toBlob(async blob => {
      const f = new File([blob], `${isV ? 'سند' : 'فاتورة'}-${inv.no}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) {} }
      else { const u = URL.createObjectURL(blob), el = document.createElement('a'); el.href = u; el.download = f.name; el.click(); setTimeout(() => URL.revokeObjectURL(u), 3000); }
    }, 'image/png');
  }
  /* ---------- طباعة مباشرة مع الحفظ (بلوتوث من المتصفح) ---------- */
  async function printDirect(inv) {
    if (!navigator.bluetooth) { toast('المتصفح لا يدعم البلوتوث — اختر طريقة طباعة', 1); return open(inv); }
    try {
      toast('🔵 جارٍ الاتصال بالطابعة…');
      const conn = connect(false); // لازم يبلّش فوراً مع الكبسة حتى يقبل المتصفح يفتح قائمة الطابعات
      conn.catch(() => {});
      await loadLogo();
      const canvas = make(inv);
      await conn;
      await send(escpos(canvas), p => toast(`🖨 جارٍ الطباعة… ${Math.round(p * 100)}%`));
      toast('✅ تمت طباعة ' + docName(inv));
      if (!isVoucher(inv)) location.hash = '#/'; // بعد طباعة الفاتورة منرجع عالرئيسية
    } catch (e) {
      ch = null;
      const nm = isVoucher(inv) ? 'السند' : 'الفاتورة';
      if (e && e.name === 'NotFoundError') toast(`ما اخترت طابعة — ${nm} محفوظ${isVoucher(inv) ? '' : 'ة'}`, 1);
      else { toast(`❌ تعذّرت الطباعة بالبلوتوث — ${nm} محفوظ${isVoucher(inv) ? '' : 'ة'}، جرّب طريقة أخرى`, 1); open(inv); }
    }
  }
  return { open, pdfBlob, printDirect, warm, pill, build: (inv, opt) => make(inv, opt), buildVoucher, picture, pdf: pdfDoc, pdfA4, pdfName, a4Pages, debtsPages, debtsPdf, escpos, loadLogo, balances, vBalances };
})();
window.Receipt = Receipt;
