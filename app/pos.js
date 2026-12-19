'use strict';
// دفتر — موبايل المندوب: التجهيز، شاشة القفل، صندوق الواتساب، التعديلات المرفوضة، والتثبيت كتطبيق
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- صفحة تجهيز موبايل المندوب (من الباركود الخاص فيه) ------------------------- */
V.pos = V.sellersetup = (id, q, view) => {
  const name = (q.name || '').trim();
  if (name) try { localStorage.setItem(REP_KEY, name); } catch (e) { /* */ }
  const info = window.Cloud ? Cloud.info() : {};
  if (info.member) return go('#/'); // حساب المندوب: دغري نقطة البيع
  // باركود نقطة البيع (أو موبايل بعت طلب من قبل): منبعت طلب تفعيل ومنستنى المدير
  const company = q.c || (info.posReq && info.posReq.company);
  if (company && window.Cloud && !(info.linked && !info.member)) {
    try { localStorage.setItem(POS_DEV_KEY, '1'); } catch (e) { /* */ }
    applySellerUI();
    const repN = name || (info.posReq && info.posReq.name) || repName() || 'مندوب';
    if (q.c) history.replaceState(null, '', '#/pos');
    const show = (html) => {
      if (!/^#\/(pos|sellersetup)/.test(location.hash)) return;
      view.innerHTML = head(`🧑‍💼 نقطة البيع — ${esc(repN)}`) + `<div class="card" style="text-align:center">${html}</div>` + stashHtml();
      bindStash(view);
    };
    const waitHtml = `<p style="font-size:42px;margin:6px 0">⏳</p><p><b>بانتظار تفعيل المدير</b></p><p class="muted">اطلب من المدير الضغط على «✓ تفعيل» من جهازه.<br>تُفتح نقطة البيع تلقائياً فور التفعيل.</p><div class="acts" style="justify-content:center"><button class="btn pri" id="posChk">🔄 تحقّق الآن</button></div>`;
    const check = async () => {
      try {
        if (!Cloud.info().posReq || q.c || !Cloud.info().signedIn) { await Cloud.posJoin(company, repN); q.c = ''; }
        const r = await Cloud.posCheck();
        if (r === 'ok') { clearInterval(window._posPoll); history.replaceState(null, '', '#/'); route(); toast('✓ تفعّلت نقطة البيع'); return; }
        if (r === 'rejected') {
          clearInterval(window._posPoll);
          show(`<p style="font-size:42px;margin:6px 0">⛔</p><p><b>نقطة البيع غير مفعّلة على هذا الجهاز</b></p><p class="muted">رفض المدير الطلب أو أوقف هذا الجهاز.</p><div class="acts" style="justify-content:center"><button class="btn pri" id="posAgain">📲 أرسل طلب تفعيل من جديد</button></div>`);
          const a = $('#posAgain', view); if (a) a.onclick = async () => { a.disabled = true; try { await Cloud.posJoin(company, repN); } catch (e) { toast(e.message, 1); } route(); };
          return;
        }
        show(waitHtml); const b = $('#posChk', view); if (b) b.onclick = check;
      } catch (e) {
        show(`<p class="bad">${esc(e.message)}</p><p class="muted">تأكد من وجود اتصال بالإنترنت.</p><div class="acts" style="justify-content:center"><button class="btn pri" id="posChk">🔄 أعد المحاولة</button></div>`);
        const b = $('#posChk', view); if (b) b.onclick = check;
      }
    };
    show('<p>⏳ لحظة…</p>');
    clearInterval(window._posPoll);
    window._posPoll = setInterval(() => { if (!/^#\/(pos|sellersetup)/.test(location.hash) || Cloud.info().member) return clearInterval(window._posPoll); check(); }, 6000);
    check();
    return;
  }
  const ownerIn = info.linked && !info.member;
  if (!ownerIn) try { localStorage.setItem(POS_DEV_KEY, '1'); } catch (e) { /* */ }
  applySellerUI();
  view.innerHTML = head(`🧑‍💼 تجهيز نقطة البيع${name ? ' — ' + esc(name) : ''}`) + `
  <div class="card">
    ${ownerIn ? `<p class="bad"><b>⚠️ هذا الجهاز مسجّل الدخول بحساب المدير (${esc(info.email || '')}).</b><br>لتحويله إلى نقطة بيع: اضغط «تسجيل الخروج» في الأسفل، ثم سجّل الدخول بإيميل المندوب.</p>${posDevice() ? `<p><button class="btn" id="posUnlock">↩️ هذا جهاز المدير — أعد البرنامج كاملاً</button></p>` : ''}` :
    `<p><b>📷 الطريقة الأسهل:</b> من جهاز المدير ← الإعدادات ← «باركود نقطة البيع» ← صوّر الباركود بهذا الجهاز، ثم يفعّله المدير.</p>
    <p class="muted">أو: سجّل الدخول بإيميل المندوب وكلمة سره ← <b>دخول</b> (أو «إنشاء حساب جديد» في المرة الأولى). ثم اضغط <b>📂 فتح</b> على اسم الشركة.<br>⚠️ <b>لا تضغط «إنشاء ورفع بياناتي»</b>.<br>إذا لم تظهر الشركة: من جهاز المدير ← الإعدادات ← 👤 إضافة مستخدم ← إيميل المندوب، ثم عد إلى هنا.</p>`}
    <div id="cloudCard"></div></div>`;
  if (window.Cloud) Cloud.card($('#cloudCard', view)); else $('#cloudCard', view).remove();
  const ul = $('#posUnlock', view);
  if (ul) ul.onclick = () => { localStorage.removeItem(POS_DEV_KEY); applySellerUI(); toast('✓ عاد البرنامج كاملاً على هذا الجهاز'); go('#/'); };
};

/* ------------------------- شاشة القفل (أي موبايل مش مسجّل بحساب المدير) ------------------------- */
V.lock = (id, q, view) => {
  applySellerUI();
  view.innerHTML = `<div class="card" style="max-width:460px;margin:30px auto;text-align:center"><p style="font-size:46px;margin:4px 0">🔒</p><h2 style="margin:0 0 6px">${APP_NAME}</h2><p class="muted">البرنامج مقفل. سجّل الدخول بإيميل المدير وكلمة سره ← ثم اضغط <b>📂 فتح</b> على اسم الشركة.</p></div><div class="card" id="cloudCard" style="max-width:460px;margin:0 auto"></div>`;
  Cloud.card($('#cloudCard', view), { gate: true });
};

/* ---- صندوق الواتساب: فواتير وقبوضات المندوب بتنبعت للزبون من موبايل المدير (من رقم المحل، ومعها رصيد الزبون) ----
   المندوب بيعلّم المستند (waReq) ← بيوصل للمدير بالمزامنة ← المدير بيكبس «ابعت» فبتنفتح محادثة الزبون جاهزة (waSent) */
const waWant = d => !!(d && d.waReq && !d.waSent);
const waPartyOf = (kind, d) => acc(kind === 'invoices' ? d.party : d.acc);
const waTextFor = (kind, d) => (kind === 'invoices' ? waInvoiceText(d) : waVoucherText(d));
const outboxDocs = () => [...db.invoices.filter(waWant).map(d => ({ kind: 'invoices', d })), ...db.vouchers.filter(waWant).map(d => ({ kind: 'vouchers', d }))]
  .sort((a, b) => num(a.d.waReq) - num(b.d.waReq));
const waBadge = d => (d && d.waSent && !d.waSkip ? ' <small title="أُرسلت إلى الزبون من جهاز المدير">✅</small>' : waWant(d) ? ' <small title="بانتظار أن يرسلها المدير إلى الزبون">📤</small>' : '');
// الفاتورة أو السند على واتساب: صورة عالية الجودة (نفس الإيصال) — أو نص إذا اخترت هيك بالإعدادات
const waCaption = (kind, d) => {
  const t = kind === 'invoices' ? (INV_TYPES[d.type] || 'فاتورة') : d.type === 'receipt' ? 'سند قبض' : 'سند دفع';
  const amt = kind === 'invoices' ? invTotals(d).net : num(d.amount);
  return `${waHead()}\n${t} رقم ${d.no}${repTag(d)} — ${fmt(amt)} ${docSym(d)}\nشكراً لتعاملكم معنا 🌹`;
};
async function waSendDoc(kind, d, onSent) {
  const a = waPartyOf(kind, d);
  // الأساسي: نص (بيروح دغري على رقم الزبون) — والصورة والـ PDF إذا اخترتهن بالإعدادات
  const mode = db.settings.waMode === 'pdf' ? 'pdf' : db.settings.waMode === 'img' ? 'img' : 'text';
  if (mode === 'text' || !window.Receipt || !Receipt.picture) return waSend(a, waTextFor(kind, d), onSent);
  /* 🖼 صورة مباشرة: الواتساب ما بيسمح لأي برنامج يبعت صورة لرقم معيّن (بس نص) —
     فمنسخ الصورة ومنفتح محادثة الزبون دغري، وهو بيلصقها بكبسة وبيبعت. إذا الموبايل ما بيقدر ينسخ صور ← قائمة المشاركة */
  const share = () => waShareDoc(kind, d, onSent, mode);
  if (mode === 'img' && a && !isWalkin(a.id) && waCanCopyPic()) {
    return waSend(a, '', onSent, {
      copy: () => { toast('🖼 جارٍ تجهيز الصورة…'); return navigator.clipboard.write([new ClipboardItem({ 'image/png': Receipt.picture(d).then(b => b || Promise.reject(new Error('no image'))) })]); },
      share,
    });
  }
  return share();
}
const waCanCopyPic = () => !!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write && (!ClipboardItem.supports || ClipboardItem.supports('image/png')));
// بعد ما تنسخت الصورة: أول ٣ مرات منشرح كيف تلصقها بالمحادثة، وبعدها بتنفتح المحادثة دغري
const WA_HELP_KEY = 'daftar_paste_help';
function waPasteHelp(a, open, share) {
  let n = 0; try { n = +localStorage.getItem(WA_HELP_KEY) || 0; } catch (e) { /* */ }
  if (n >= 3) { toast('🖼 نُسخت الصورة — في المحادثة اضغط «مشاركة» بجانب [صورة] ثم أرسل'); return open(); }
  try { localStorage.setItem(WA_HELP_KEY, String(n + 1)); } catch (e) { /* */ }
  const f = modal('🖼 الصورة جاهزة', `<p style="margin-top:0">✓ نُسخت الصورة. ستُفتح الآن محادثة <b>${esc((a && a.name) || 'الزبون')}</b> على واتساب، وفيها:</p>
    <ol style="line-height:1.9;padding-inline-start:22px;margin:6px 0 12px">
      <li>يظهر في الأسفل شريط <b>«[صورة] مشاركة»</b> ← اضغط <b>«مشاركة»</b><br><small class="muted">إذا لم يظهر: اضغط ضغطة مطوّلة على خانة الكتابة ← «لصق»</small></li>
      <li>أرسل ✅</li>
    </ol>
    <div class="rc-ways">
      <button type="button" class="btn wa" id="waOpen">💬 افتح المحادثة</button>
      <button type="button" class="btn" id="waShr">📤 لم ينجح اللصق؟ أرسلها من قائمة المشاركة</button>
    </div>
    <p class="muted" style="font-size:12px;margin-bottom:0">يظهر هذا الشرح في أول ٣ مرات فقط.</p>`);
  $('#waOpen', f).onclick = () => { $('#dlg').close(); open(); };
  $('#waShr', f).onclick = () => { $('#dlg').close(); share(); };
}
// مشاركة الصورة/الـ PDF من قائمة المشاركة (بتختار المحادثة)
async function waShareDoc(kind, d, onSent, mode) {
  const a = waPartyOf(kind, d);
  let blob = null;
  try { toast(mode === 'pdf' ? '📄 جارٍ تجهيز ملف PDF…' : '🖼 جارٍ تجهيز الصورة…'); blob = mode === 'pdf' ? await (Receipt.pdfA4 || Receipt.pdf)(d) : await Receipt.picture(d); } catch (e) { /* */ }
  if (!blob) return waSend(a, waTextFor(kind, d), onSent);
  // الـ PDF: صفحة A4 واسمه متل «فاتورة مبيع [23658] اسم الزبون.pdf» (هيك بيطلع بالواتساب) وبلا نص معه
  // الصورة: اسمها بالإنجليزي (بعض الأجهزة بتغيّر الأسماء العربية لـ «download»)
  const pdf = mode === 'pdf', type = pdf ? 'application/pdf' : 'image/png';
  const name = pdf && Receipt.pdfName ? Receipt.pdfName(d) : `${kind === 'invoices' ? 'invoice' : d.type === 'receipt' ? 'receipt' : 'payment'}-${d.no}.${pdf ? 'pdf' : 'png'}`, file = new File([blob], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    if (a) toast(`📤 اختر محادثة «${a.name}» من واتساب`);
    try { await navigator.share(pdf ? { files: [file] } : { files: [file], text: waCaption(kind, d) }); if (onSent) onSent(); }
    catch (e) { if (!e || e.name !== 'AbortError') { toast('تعذّرت مشاركة الصورة — ستُرسل نصاً', 1); waSend(a, waTextFor(kind, d), onSent); } }
    return;
  }
  // جهاز ما بيدعم مشاركة الصور (متل الكمبيوتر): منزّل الصورة ومنفتح محادثة الزبون لترفقها
  const u = URL.createObjectURL(blob), el = document.createElement('a'); el.href = u; el.download = name;
  document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000);
  toast(mode === 'pdf' ? '📄 نزل الـ PDF — ارفقه بمحادثة الزبون' : '🖼 نزلت الصورة — ارفقها بمحادثة الزبون', 1);
  waSend(a, waCaption(kind, d), onSent);
}
// موبايل المندوب: من وين تنبعت الرسالة؟
function repWaAsk(kind, d) {
  const a = waPartyOf(kind, d);
  if (!a || isWalkin(a.id)) return toast('لا يوجد زبون على هذا المستند — اختر زبوناً أولاً', 1);
  const status = d.waSent && !d.waSkip ? '<p class="ok">✅ أرسلها المدير إلى الزبون مسبقاً.</p>' : d.waReq ? '<p class="muted">📤 أُرسلت إلى المدير مسبقاً — بانتظار أن يرسلها.</p>' : '';
  const f = modal('📤 إرسال لـ ' + a.name + ' على واتساب', `${status}
    <div class="rc-ways">
      <button type="button" class="btn wa" id="waMgr">📤 من جهاز المدير <small>(من رقم المحل، ومعها رصيد الزبون)</small></button>
      <button type="button" class="btn" id="waMine">📱 من جهازي الآن</button>
    </div>`);
  $('#waMgr', f).onclick = () => {
    $('#dlg').close();
    if (!d.waReq || d.waSent) { d.waReq = Date.now(); delete d.waSent; delete d.waSkip; save(); }
    toast('✓ وصلت إلى المدير — سيرسلها إلى الزبون من جهازه'); route();
  };
  $('#waMine', f).onclick = () => { $('#dlg').close(); waSendDoc(kind, d); };
}
// موبايل المدير: إشعار صغير فوق إذا في رسائل من المندوب بانتظار الإرسال (بينسكّر بـ×، وبيرجع إذا إجت رسائل جديدة)
function waOutboxBar() {
  let bar = document.getElementById('waOutBar');
  const n = isSeller() || window.__tabInactive ? 0 : outboxDocs().length;
  const hid = +(sessionStorage.getItem('waOutHide') || 0);
  if (n < hid) sessionStorage.setItem('waOutHide', n);
  if (!n || n <= hid || /^#\/outbox/.test(location.hash)) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'waOutBar'; bar.className = 'notif'; bar.setAttribute('role', 'status');
    document.body.appendChild(bar);
    bar.onclick = e => {
      if (e.target.closest('.notif-x')) { sessionStorage.setItem('waOutHide', bar.dataset.n); bar.classList.add('out'); setTimeout(() => { bar.remove(); rejectsBar(); }, 200); return; }
      bar.remove(); go('#/outbox');
    };
  }
  bar.dataset.n = n;
  bar.style.top = document.getElementById('posReqBar') ? '120px' : '10px';
  bar.innerHTML = `<span class="notif-ic">📤</span><span class="notif-tx"><b>${n} رسالة من المندوب</b><small>بانتظار إرسالها إلى الزبائن — اضغط للفتح</small></span><button type="button" class="notif-x" aria-label="إغلاق">×</button>`;
}
/* ---- تعديلات المندوب يلي انرفضت (المدير كان عدّل نفس الفاتورة قبله): بتوصل للمدير يقرّر ---- */
function rejectsBar() {
  let bar = document.getElementById('rejBar');
  const n = isSeller() || window.__tabInactive || !window.Cloud ? 0 : Cloud.rejects().length;
  if (!n || /^#\/rejects/.test(location.hash)) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'rejBar'; document.body.appendChild(bar); bar.onclick = () => { bar.remove(); go('#/rejects'); }; }
  let y = 10; ['posReqBar', 'waOutBar'].forEach(b => { const e = document.getElementById(b); if (e) y += e.offsetHeight + 8; });
  bar.style.top = y + 'px';
  bar.innerHTML = `<b>⚠️ ${n === 1 ? 'في تعديل من المندوب ما انقبل' : `في ${n} تعديلات من المندوب ما انقبلت`} — شوفه وقرّر</b><div><button class="btn pri">افتح</button></div>`;
}
const rejDocName = (kind, d) => (kind === 'invoices' ? INV_TYPES[d.type] || 'فاتورة' : d.type === 'receipt' ? 'سند قبض' : 'سند دفع') + ' رقم ' + d.no;
// مقارنة: النسخة يلي عندك ↔ تعديل المندوب (بس الخانات يلي تغيّرت)
function rejDiff(kind, a, b) {
  const nm = id => { const x = id && acc(id); return x ? x.name : (id ? '؟' : '—'); };
  const itn = id => { const x = db.items.find(i => i.id === id); return x ? x.name : '؟'; };
  const PAY = { cash: 'نقدي', credit: 'آجل' };
  const f = kind === 'invoices'
    ? [['التاريخ', d => d.date], ['الزبون', d => nm(d.party)], ['الدفع', d => PAY[d.pay] || d.pay], ['الصندوق', d => d.pay === 'cash' ? nm(d.cashAcc) : '—'],
      ['الحسم', d => fmt(d.discount)], ['الإضافة', d => fmt(d.addition)], ['ملاحظة', d => d.note || ''], ['المجموع', d => `${fmt(invTotals(d).net)} ${docSym(d)}`]]
    : [['التاريخ', d => d.date], ['الحساب', d => nm(d.acc)], ['الصندوق', d => nm(d.cashAcc)], ['المبلغ', d => `${fmt(d.amount)} ${docSym(d)}`], ['ملاحظة', d => d.note || '']];
  const rows = [];
  f.forEach(([l, g]) => { const x = String(g(a) ?? ''), y = String(g(b) ?? ''); if (x !== y) rows.push(`<tr><td>${esc(l)}</td><td>${esc(x)}</td><td class="rej-new">${esc(y)}</td></tr>`); });
  if (kind === 'invoices') {
    const sum = d => { const m = new Map(); (d.lines || []).forEach(l => { const o = m.get(l.item) || { q: 0, p: num(l.price) }; o.q += num(l.qty); m.set(l.item, o); }); return m; };
    const A = sum(a), B = sum(b);
    [...new Set([...A.keys(), ...B.keys()])].forEach(k => {
      const s = o => (o ? `${fmt(o.q)} × ${fmt(o.p)}` : '— (غير موجودة)'), x = s(A.get(k)), y = s(B.get(k));
      if (x !== y) rows.push(`<tr><td>📦 ${esc(itn(k))}</td><td>${esc(x)}</td><td class="rej-new">${esc(y)}</td></tr>`);
    });
  }
  return rows.length ? table(['', 'لديك الآن', 'تعديل المندوب'], rows.join(''), '', 'rej-tbl') : '<p class="muted">لا يوجد فرق في الأرقام (تغيّرت تفاصيل صغيرة فقط).</p>';
}
V.rejects = (id, q, view) => {
  const list = window.Cloud ? Cloud.rejects() : [];
  const card = (x, i) => {
    const cur = db[x.kind].find(d => d.id === x.id), d = x.data || cur;
    const dev = String(x.rep || '').startsWith('⇄'); // من جهاز تاني للمدير (موبايل/كمبيوتر) — مش من مندوب
    const doc = x.kind === 'invoices' ? 'هذه الفاتورة' : 'هذا السند';
    const what = !x.data ? (dev ? `<p class="bad"><b>حذفتَ</b> ${doc} من جهازك الآخر وهو بلا إنترنت، لكنه كان قد تعدّل من جهاز آخر — إذا اعتمدت الحذف يُحذف.</p>` : `<p class="bad">حاول المندوب <b>حذف</b> ${doc}.</p>`)
      : !cur ? '<p class="bad">كنت قد حذفتها — إذا اعتمدت تعديله تعود.</p>'
      : rejDiff(x.kind, cur, x.data);
    return `<div class="card rej-row"><b>${esc(rejDocName(x.kind, d))}</b> <small class="muted">· ${dev ? esc(String(x.rep).replace(/^⇄\s*/, '')) : 'مندوب: ' + esc(x.rep || '؟')}${x.at && !isNaN(new Date(x.at)) ? ' · ' + esc(new Date(x.at).toLocaleString('sv-SE').slice(0, 16)) : ''}</small>
      ${what}
      <div class="acts"><button class="btn pri" data-act="ok" data-id="${i}">✓ ${dev ? 'اعتماد هذا التعديل' : 'اعتماد تعديله'}</button><button class="btn" data-act="no" data-id="${i}">✕ تجاهل (الإبقاء على نسختي)</button></div></div>`;
  };
  view.innerHTML = head('⚠️ تعديلات المندوب غير المقبولة', '<a class="btn" href="#/">رجوع</a>') +
    (list.length ? `<p class="muted">عدّل المندوب هذه المستندات دون اتصال، لكنك كنت قد عدّلتها قبله (أو أن التعديل غير مسموح له)، فرفض السيرفر تعديله وبقيت نسختك. اطّلع على الفرق وقرّر.</p>${list.map(card).join('')}`
      : '<div class="card"><p class="muted">✅ لا يوجد شيء بانتظارك.</p></div>') +
    (list.some(x => String(x.rep || '').startsWith('⇄')) ? '<p class="muted">«جهازك الآخر»: تعديل عملته على جهاز وهو بلا إنترنت، بينما كان المستند قد تعدّل أو انحذف من جهاز آخر — بقيت النسخة الأحدث، واعتماد التعديل يعيد نسختك.</p>' : '');
  onAct(view, {
    ok: async (i, b) => {
      const x = list[+i]; if (!x) return; b.disabled = true;
      const arr = db[x.kind], k = arr.findIndex(d => d.id === x.id);
      if (!x.data) { if (k >= 0) arr.splice(k, 1); }
      else if (k >= 0) { const o = arr[k]; Object.keys(o).forEach(f => delete o[f]); Object.assign(o, x.data); }
      else arr.push(x.data);
      save();
      try { await Cloud.rejDone(x); } catch (e) { /* بينشال لحاله بالمزامنة الجاية (صار نفس الموجود) */ }
      toast('✓ اعتمدنا تعديل المندوب'); route();
    },
    no: async (i, b) => {
      const x = list[+i]; if (!x) return; b.disabled = true;
      try { await Cloud.rejDone(x); toast('تم — بقيت نسختك'); } catch (e) { toast('تعذّر ذلك (تأكد من الاتصال بالإنترنت): ' + e.message, 1); }
      route();
    },
  });
  rejectsBar();
};
V.outbox = (id, q, view) => {
  const list = outboxDocs();
  const row = ({ kind, d }, i) => {
    const a = waPartyOf(kind, d), amt = kind === 'invoices' ? invTotals(d).net : num(d.amount);
    return `<div class="card ob-row"><div><b>${kind === 'invoices' ? esc(INV_TYPES[d.type] || 'فاتورة') : d.type === 'receipt' ? 'سند قبض' : 'سند دفع'} رقم ${esc(d.no)}</b> — ${esc(a ? a.name : '؟')}<br>
      <small class="muted">${esc(d.date)} · ${fmt(amt)} ${esc(docSym(d))}${d.rep ? ' · مندوب: ' + esc(d.rep) : ''}${a && a.phone ? '' : ' · <span class="bad">لا يوجد رقم للزبون</span>'}</small></div>
      <div class="acts"><button class="btn wa${i ? '' : ' pri'}" data-act="send" data-id="${i}">📤 إرسال</button><button class="btn" data-act="skip" data-id="${i}" title="تخطّي دون إرسال">✕</button></div></div>`;
  };
  view.innerHTML = head('📤 رسائل إلى الزبائن', '<a class="btn" href="#/">رجوع</a>') +
    (list.length ? `<p class="muted">فواتير ومقبوضات أنشأها المندوب وطلب إرسالها إلى الزبون من جهازك. اضغط «إرسال» ← تُفتح محادثة الزبون ${db.settings.waMode === 'img' ? 'والصورة منسوخة ← الصقها' : 'والرسالة جاهزة'} ← اضغط إرسال في واتساب ثم عد إلى هنا.</p>${list.map(row).join('')}`
      : '<div class="card"><p class="muted">✅ لا توجد رسائل بانتظار الإرسال.</p></div>');
  onAct(view, {
    send: i => { const it = list[+i]; if (!it) return; const a = waPartyOf(it.kind, it.d); if (!a) return toast('الزبون غير موجود', 1);
      waSendDoc(it.kind, it.d, () => { it.d.waSent = Date.now(); save(); setTimeout(route, 400); }); },
    skip: i => { const it = list[+i]; if (!it || !confirm('ألا تريد إرسال هذه الرسالة؟ (ستُزال من الصندوق)')) return; it.d.waSent = Date.now(); it.d.waSkip = 1; save(); route(); },
  });
  waOutboxBar();
};

/* ---- مبيعات ما وصلت للمدير (موبايل انوقف وكان فيه فواتير ما ارتفعت) ---- */
const stashText = x => {
  const L = [`*مبيعات ما وصلت للمدير — ${repName() || 'مندوب'}*`];
  for (const d of x.docs) {
    const sym = d.cur === 'fx' ? x.fx : x.cur;
    if (d.kind === 'invoices') {
      L.push(`🧾 ${INV_TYPES[d.type] || 'فاتورة'} رقم ${d.no} — ${d.date} — ${x.names[d.party] || 'زبون عام'} — ${d.pay === 'cash' ? 'نقدي' : 'آجل'}`);
      (d.lines || []).forEach(l => L.push(`   • ${(x.names[l.item] || 'مادة') + (l.vn ? ` (${l.vn})` : '')}: ${fmt(l.qty)} × ${fmt(l.price)} = ${fmt(num(l.qty) * num(l.price))}`));
      L.push(`   *الصافي: ${fmt(invTotals(d).net)} ${sym}*`);
    } else L.push(`📥 سند ${d.type === 'receipt' ? 'قبض' : 'دفع'} رقم ${d.no} — ${d.date} — ${x.names[d.acc] || ''}: *${fmt(d.amount)} ${sym}*`);
  }
  return L.join('\n');
};
function stashHtml() {
  const x = window.Cloud && Cloud.info().stash; if (!x || !x.docs || !x.docs.length) return '';
  const inv = x.docs.filter(d => d.kind === 'invoices').length, vch = x.docs.length - inv;
  return `<div class="card warn-card"><p><b>⚠️ يوجد ${inv ? inv + ' فاتورة' : ''}${inv && vch ? ' و' : ''}${vch ? vch + ' سند' : ''} لم تصل إلى المدير</b> (أُنشئت دون اتصال قبل إيقاف هذا الجهاز).</p>
    <p class="muted">وهي محفوظة على الجهاز، <b>وتُرفع تلقائياً</b> إذا أعاد المدير تفعيلك. أو أرسلها إلى المدير الآن:</p>
    <div class="acts"><button type="button" class="btn pri" id="stashWa">📤 أرسلها إلى المدير عبر واتساب</button></div></div>`;
}
function bindStash(view) {
  const b = $('#stashWa', view); if (!b) return;
  b.onclick = () => { const x = Cloud.info().stash; if (x) window.open('https://wa.me/?text=' + encodeURIComponent(stashText(x)), '_blank'); };
}

/* ---- تثبيت البرنامج كتطبيق (موبايل نقطة البيع ما عنده قائمة، فمنبيّن الزر بالرئيسية) ---- */
const isStandalone = () => { try { return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true; } catch (e) { return false; } };
function installCardHtml() {
  if (isStandalone()) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const how = ios ? 'من Safari: اضغط زر المشاركة <b>⬆️</b> ← <b>«إضافة إلى الشاشة الرئيسية»</b>'
    : 'من Chrome: اضغط <b>⋮</b> (في الأعلى) ← <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b>';
  return `<div class="card" id="installCard" style="text-align:center"><p><b>📲 ثبّت نقطة البيع كتطبيق</b></p>
    <p class="muted">تظهر أيقونة على الشاشة الرئيسية وتُفتح مباشرة دون المتصفح — وتعمل دون إنترنت.</p>
    ${window.__installEvt ? '<div class="acts" style="justify-content:center"><button type="button" class="btn pri" id="installNow">📲 التثبيت الآن</button></div>' : `<p class="muted" style="margin:0">${how}</p>`}</div>`;
}
function bindInstall(view) {
  const b = $('#installNow', view); if (!b) return;
  b.onclick = async () => {
    const e = window.__installEvt; if (!e) return;
    e.prompt(); const r = await e.userChoice.catch(() => null); window.__installEvt = null;
    if (r && r.outcome === 'accepted') { const c = $('#installCard'); if (c) c.remove(); toast('✓ أُضيفت نقطة البيع إلى الشاشة الرئيسية'); } else route();
  };
}

/* ------------------------- لوحة صاحب البرنامج: اشتراكات كل المحلات ------------------------- */
V.admin = async (id, q, view) => {
  if (!window.Cloud || !Cloud.info().admin) return go('#/settings');
  view.innerHTML = '<div class="ph"><h2>👑 الاشتراكات</h2></div><p class="muted">⏳ جارٍ التحميل…</p>';
  let list;
  try { list = await Cloud.adminList() || []; } catch (e) { view.innerHTML = `<div class="card"><p class="bad">تعذّر التحميل: ${esc(e.message)}</p></div>`; return; }
  if (location.hash !== '#/admin') return;
  const day = t => (t ? isoLocal(new Date(t)) : '—');
  const status = c => {
    if (!c.paid_until) return '<b class="pos">♾ دون حد</b>';
    const left = Math.ceil((Date.parse(c.paid_until) - Date.now()) / 864e5);
    return left > 0 ? `<b class="${left <= 7 ? 'bad' : 'pos'}">✅ حتى ${day(c.paid_until)}</b> <small class="muted">(بقي ${left} يوم)</small>` : `<b class="neg">⛔ انتهى ${day(c.paid_until)}</b>`;
  };
  const n = { all: list.length, on: list.filter(c => !c.paid_until || Date.parse(c.paid_until) > Date.now()).length };
  view.innerHTML = `<div class="ph"><h2>👑 الاشتراكات</h2></div>
  <p class="muted">${n.all} محل — ${n.on} فعّال، ${n.all - n.on} منتهٍ. يحصل كل محل جديد على <b>شهر تجربة</b> تلقائياً، ثم يصبح للقراءة فقط (لا يُحذف شيء).</p>
  ${list.map(c => `<div class="card" data-id="${esc(c.id)}">
    <h3 style="margin:0">${esc(c.name || '—')}</h3>
    <p class="muted" style="margin:4px 0">${esc(c.email || '')} · أُنشئ ${day(c.created_at)} · ${fmt(c.recs || 0)} سجل · آخر نشاط ${day(c.last_at)}</p>
    <p style="margin:4px 0">${status(c)}</p>
    <div class="adm-row"><button class="btn pri" data-add="1">+ شهر</button><button class="btn pri" data-add="12">+ سنة</button><button class="btn" data-set="inf">♾ دون حد</button><button class="btn red" data-set="stop">⛔ إيقاف</button></div>
  </div>`).join('') || '<p class="muted">لا توجد محلات.</p>'}`;
  view.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const card = b.closest('[data-id]'), c = list.find(x => x.id === card.dataset.id); if (!c) return;
    let until;
    if (b.dataset.add) {
      // التمديد من آخر الاشتراك (أو من اليوم إذا خالص)
      const d = new Date(Math.max(Date.now(), c.paid_until ? Date.parse(c.paid_until) : Date.now()));
      d.setMonth(d.getMonth() + Number(b.dataset.add)); until = d.toISOString();
    } else if (b.dataset.set === 'inf') { if (!confirm(`جعل «${c.name}» دون حد (لا ينتهي أبداً)؟`)) return; until = null; }
    else { if (!confirm(`إيقاف «${c.name}» الآن؟ يصبح للقراءة فقط (لا يُحذف شيء)`)) return; until = new Date().toISOString(); }
    b.disabled = true;
    try { await Cloud.adminSet(c.id, until); toast('✓ ' + c.name + ': ' + (until ? 'حتى ' + day(until) : 'دون حد')); route(); }
    catch (err) { b.disabled = false; toast('تعذّر ذلك: ' + err.message, 1); }
  };
};
