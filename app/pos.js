'use strict';
// دفتر — نقطة البيع: موبايل المندوب (التجهيز، شاشة القفل، صندوق الواتساب، التعديلات المرفوضة، المبيعات العالقة)
// وعند المدير: باركود المندوب، أجهزة نقطة البيع، ومحصّلو الديون
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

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
  list.filter(r => r.approved).forEach(r => ensureRepBox(r.name)); // صندوق لكل مندوب مفعّل
  const colls = new Map((await Cloud.collList()).map(c => [c.user_id, c]));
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
