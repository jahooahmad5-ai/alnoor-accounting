'use strict';
// دفتر — واتساب: نص الفاتورة والسند وكشف الحساب، رقم الزبون، الإرسال (نص/صورة/PDF)، وصندوق رسائل المندوب (📤)
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

/* ------------------------- واتساب ------------------------- */
/* يحوّل رقم سوري محلي (09xxxxxxxx) إلى صيغة دولية 9639xxxxxxxx */
const waPhone = raw => {
  let d = String(raw || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0') && d.length >= 9 && d.length <= 11) d = '963' + d.slice(1);   // رقم محلي سوري
  else if (d.length === 9 && d.startsWith('9')) d = '963' + d;
  return d.length >= 9 ? d : '';
};
const balWords = (a, b) => {
  if (!r2(b)) return '*الحساب مسدّد بالكامل* ✅';
  const isCust = a.type === 'asset';
  const owes = isCust ? b > 0 : b < 0;
  const m = Math.abs(b);
  let t = `*${fmt(m)} ${cur()} ${owes ? 'مستحقة عليكم' : 'لكم لدينا'}*`;
  if (oldOn()) t += `\n(بالقديم: ${oldAmt(m)})`;
  if (FX().rate) t += `\n(≈ ${fmt(m / FX().rate)} ${FX().sym})`;
  return t;
};
/* إرسال مباشر: بعد أول مرة بتبعت فيها لزبون على رقمه، المرات الجاية بتنفتح محادثته دغري (بلا شاشة التأكيد).
   محفوظ على هالموبايل: رقم الزبون (بالصيغة الدولية) — وإذا تغيّر رقمه ببطاقته، بترجع شاشة التأكيد مرة */
const WA_KEY = 'daftar_wa_direct';
const waMap = () => { try { return JSON.parse(localStorage.getItem(WA_KEY) || '{}') || {}; } catch (e) { return {}; } };
// ph: رقم ← ابعت دغري عليه؛ 'ask' ← اسألني كل مرة (لهالزبون)؛ '' ← رجّعه للافتراضي
function waSetDirect(id, ph) {
  const m = waMap(); if (ph) m[id] = ph; else delete m[id];
  try { localStorage.setItem(WA_KEY, JSON.stringify(m)); } catch (e) { /* */ }
}
/* إرسال تلقائي (من الإعدادات، شغّال افتراضياً): أي زبون إله رقم ببطاقته بتنفتح محادثته دغري بلا شاشة تأكيد —
   إلا إذا اخترت لهالزبون «اسألني كل مرة» */
const waAutoOn = () => db.settings.waAutoDirect !== '0';
const waDirectFor = a => {
  if (!a || isWalkin(a.id)) return '';
  const d = waMap()[a.id], cur = waPhone(a.phone);
  if (d === 'ask') return '';
  if (waAutoOn()) return cur || d || '';
  if (!d) return '';
  return !cur || cur === d ? d : '';
};
const waUrl = (ph, text) => `https://wa.me/${ph || ''}${text ? '?text=' + encodeURIComponent(text) : ''}`;
function waSend(a, text, onSent, pic) {
  const open = (ph, msg) => {
    window.open(waUrl(ph, text), '_blank');
    if (msg) toast(msg);
    if (onSent) onSent();
  };
  // pic (وضع الصورة): منسخ الصورة قبل ما نطلع من البرنامج، وبعدين بتنفتح محادثة الزبون — وإذا ما زبط النسخ بتطلع قائمة المشاركة
  const go = async (ph, msg) => {
    if (!pic) return open(ph, msg);
    try { await pic.copy(); } catch (e) { return pic.share(); }
    waPasteHelp(a, () => open(ph), pic.share);
  };
  const direct = waDirectFor(a);
  if (direct) { go(direct, `📤 جارٍ فتح واتساب ${a.name} (+${direct})`); return; }
  // شاشة تأكيد: لمين رح تنبعت، والرقم قابل للتعديل، أو اختيار المحادثة من واتساب نفسه
  const canPick = 'contacts' in navigator && 'ContactsManager' in window;
  modal('📤 إرسال على واتساب', `
    ${a ? `<p style="margin-top:0">إلى: <b>${esc(a.name)}</b></p>` : ''}
    <label class="fld"><span>رقم الواتساب${a ? ' (يُحفظ مع الحساب)' : ''}</span>
      <div style="display:flex;gap:6px"><input id="waPh" type="tel" inputmode="tel" dir="ltr" placeholder="09xxxxxxxx" value="${esc((a && a.phone) || '')}" style="flex:1">
      ${canPick ? '<button type="button" class="btn" id="waC" title="من جهات الاتصال">📇</button>' : ''}</div></label>
    <p class="muted" id="waHint" style="font-size:13px;margin:6px 0"></p>
    ${a ? '<label class="wa-dir"><input type="checkbox" id="waDir" checked> 📌 في المرات القادمة أرسل مباشرة إلى هذا الرقم (دون هذه الشاشة)</label>' : ''}
    ${pic ? '<p class="muted" style="font-size:13px">🖼 ستُنسخ الصورة وتُفتح محادثة الزبون — الصقها ثم أرسل.</p>' : ''}
    <div class="rc-ways">
      <button type="button" class="btn wa" id="waGo">✅ أرسل إلى هذا الرقم</button>
      ${canPick && a && !(a && a.phone) ? '<button type="button" class="btn pri" id="waCGo">📇 اختر رقمه من جهات الاتصال وأرسل</button>' : ''}
      <button type="button" class="btn" id="waAny">${pic ? '📤 اختر المحادثة من قائمة المشاركة' : '💬 اختر المحادثة من واتساب'}</button>
    </div>
    ${text ? `<details style="margin-top:10px"><summary class="muted" style="font-size:13px">عرض الرسالة</summary><pre style="white-space:pre-wrap;font:inherit;font-size:13px;background:#f7faf9;padding:8px;border-radius:8px">${esc(text)}</pre></details>` : ''}`);
  const d = $('#dlg'), inp = $('#waPh', d), hint = $('#waHint', d);
  const upd = () => { const p = waPhone(inp.value); hint.textContent = inp.value.trim() ? (p ? '✓ الرقم: +' + p : '⚠️ الرقم غير صحيح') : 'لا يوجد رقم — يمكنك اختيار المحادثة من واتساب'; };
  inp.oninput = upd; upd();
  const c = $('#waC', d);
  const pickC = async () => { try { const [r] = await navigator.contacts.select(['tel', 'name'], { multiple: false }); if (r && r.tel && r.tel[0]) { inp.value = r.tel[0]; upd(); return true; } } catch (e) { /* */ } return false; };
  if (c) c.onclick = pickC;
  // جهات الاتصال ← بيحفظ الرقم مع الزبون وبيبعت دغري (والمرات الجاية ذاتي)
  const cg = $('#waCGo', d);
  if (cg) cg.onclick = async () => { if (await pickC()) $('#waGo', d).click(); };
  $('#waGo', d).onclick = () => {
    const ph = waPhone(inp.value);
    if (!ph) { toast('الرقم غير صحيح', 1); inp.focus(); return; }
    if (a && inp.value.trim() !== (a.phone || '')) { a.phone = inp.value.trim(); save(); }
    if (a) waSetDirect(a.id, $('#waDir', d) && $('#waDir', d).checked ? ph : 'ask');
    d.close(); go(ph);
  };
  $('#waAny', d).onclick = () => { d.close(); if (pic) pic.share(); else { waAskSave(a); open(''); } };
}
/* الواتساب ما بيخبّر البرنامج لمين بعتت — فلما ترجع من الواتساب منسألك مرة: «احفظ رقمه؟»
   وإذا حفظته (كتابة أو من جهات الاتصال) المرات الجاية بتنبعت لمحادثته ذاتي بلا اختيار */
function waAskSave(a, now) {
  if (!a || isWalkin(a.id) || waDirectFor(a)) return;
  if (now) return waAskDlg(a);
  let left = false;
  const onVis = () => {
    if (document.hidden) { left = true; return; }
    if (!left) return;
    document.removeEventListener('visibilitychange', onVis);
    setTimeout(() => waAskDlg(a), 300);
  };
  document.addEventListener('visibilitychange', onVis);
  setTimeout(() => document.removeEventListener('visibilitychange', onVis), 15 * 60000);
}
function waAskDlg(a) {
  if (waDirectFor(a) || ($('#dlg') && $('#dlg').open)) return;
  const canPick = 'contacts' in navigator && 'ContactsManager' in window;
  const f = modal('💾 احفظ رقم ' + a.name, `<p style="margin-top:0">هل أرسلتها إلى <b>${esc(a.name)}</b>؟ احفظ رقم واتساب الخاص به، وفي المرات القادمة <b>تُفتح محادثته تلقائياً</b> دون أن تختارها.</p>
    <div style="display:flex;gap:6px"><input id="waSvPh" type="tel" inputmode="tel" dir="ltr" placeholder="09xxxxxxxx" value="${esc(a.phone || '')}" style="flex:1">
      ${canPick ? '<button type="button" class="btn" id="waSvC" title="من جهات الاتصال">📇</button>' : ''}</div>
    <p class="muted" id="waSvHint" style="font-size:13px;margin:6px 0"></p>
    <div class="rc-ways">
      <button type="button" class="btn wa" id="waSvOk">💾 احفظ — ويصبح الإرسال تلقائياً</button>
      <button type="button" class="btn" id="waSvNo">لاحقاً</button>
    </div>`);
  const inp = $('#waSvPh', f), hint = $('#waSvHint', f);
  const upd = () => { const p = waPhone(inp.value); hint.textContent = inp.value.trim() ? (p ? '✓ الرقم: +' + p : '⚠️ الرقم غير صحيح') : ''; };
  inp.oninput = upd; upd();
  const c = $('#waSvC', f);
  if (c) c.onclick = async () => { try { const [r] = await navigator.contacts.select(['tel', 'name'], { multiple: false }); if (r && r.tel && r.tel[0]) { inp.value = r.tel[0]; upd(); } } catch (e) { /* */ } };
  $('#waSvOk', f).onclick = () => {
    const ph = waPhone(inp.value);
    if (!ph) { toast('الرقم غير صحيح', 1); inp.focus(); return; }
    if (inp.value.trim() !== (a.phone || '')) { a.phone = inp.value.trim(); save(); }
    waSetDirect(a.id, ph);
    $('#dlg').close(); toast(`✓ تم الحفظ — في المرة القادمة تُرسل إلى ${a.name} تلقائياً`);
  };
  $('#waSvNo', f).onclick = () => $('#dlg').close();
}
const waHead = () => `*${db.settings.company}*`;
function waVoucherText(v) {
  const isR = v.type === 'receipt', a = acc(v.acc), base = num(v.amount) * docRate(v);
  let s = `${waHead()}\n${isR ? 'سند قبض' : 'سند دفع'} رقم ${v.no}${repTag(v)}\nالتاريخ: ${v.date}\n`;
  if (a) s += `${isR ? 'استلمنا من السيد' : 'دفعنا للسيد'}: ${a.name}\n`;
  s += `————————\n*المبلغ: ${fmt(v.amount)} ${docSym(v)}*\n`;
  if (v.cur === 'fx') s += `(المعادل: ${fmt(base)} ${cur()})\n`;
  s += `(بالقديم: ${oldAmt(base)})\n${moneyWords(v.amount, v)}\n`;
  if (v.note) s += `البيان: ${v.note}\n`;
  // رصيد الزبون: بس من موبايل المدير (المندوب ما بيشوف الأرصدة) — قديش باقي بعد هالدفعة
  if (a && (!isSeller() || isCollector())) {
    const VB = window.Receipt && Receipt.vBalances ? Receipt.vBalances(v) : null;
    s += VB ? `————————\nالحساب قبل الدفعة: ${fmt(Math.abs(VB.before))} ${cur()}\n*${Math.abs(VB.after) < 0.001 ? 'الحساب مسدّد' : (VB.after > 0) === (a.type === 'asset') ? 'الباقي عليكم' : 'الباقي لكم'}: ${fmt(Math.abs(VB.after))} ${cur()}*\n(بالقديم: ${oldAmt(Math.abs(VB.after))})\n`
      : `————————\nرصيد حسابكم الحالي:\n${balWords(a, partyBal(a))}\n`;
  }
  return s + 'شكراً لتعاملكم معنا 🌹';
}
function waBalanceText(a) {
  return `${waHead()}\nمرحباً ${a.name} 👋\nرصيد حسابكم بتاريخ ${today()}:\n${balWords(a, partyBal(a))}\nشكراً لتعاملكم معنا 🌹`;
}
function waStatementText(a, from, to, rows, open, bal) {
  const last = rows.slice(-15);
  const lines = last.map(({ e, l }) => `• ${e.date} | ${SRC[e.src]} ${e.no} | ${l.dr ? 'مدين ' + fmt(l.dr) : 'دائن ' + fmt(l.cr)}`).join('\n');
  return `${waHead()}\nكشف حساب: *${a.name}*\nمن ${from} إلى ${to}\n` +
    `الرصيد السابق: ${fmt(Math.abs(open))}\n` +
    (rows.length > last.length ? `(آخر ${last.length} حركة من ${rows.length})\n` : '') +
    (lines ? lines + '\n' : 'لا توجد حركات\n') +
    `————————\nالرصيد النهائي:\n${balWords(a, bal)}`;
}
function waInvoiceText(inv) {
  const t = invTotals(inv), sym = docSym(inv);
  const lines = inv.lines.map(l => { const it = db.items.find(x => x.id === l.item) || {}; return `• ${lineName(l, it)}: ${fmt(l.qty)} × ${fmt(l.price)} = ${fmt(num(l.qty) * num(l.price))}`; }).join('\n');
  const a = acc(inv.party);
  let s = `${waHead()}\n${INV_TYPES[inv.type]} رقم ${inv.no}${repTag(inv)}\nالتاريخ: ${inv.date}\n${a ? 'السيد: ' + a.name + '\n' : ''}————————\n${lines}\n————————\n`;
  if (t.disc || t.add) s += `الإجمالي: ${fmt(t.gross)}\n${t.disc ? `الحسم: ${fmt(t.disc)}${oldOn() ? ` (بالقديم ${oldAmt(t.disc * docRate(inv))})` : ''}\n` : ''}${t.add ? `إضافة: ${fmt(t.add)}${oldOn() ? ` (بالقديم ${oldAmt(t.add * docRate(inv))})` : ''}${inv.addNote ? ' (' + inv.addNote + ')' : ''}\n` : ''}`;
  s += `*الصافي: ${fmt(t.net)} ${sym}*\n`;
  if (inv.cur === 'fx') s += `(المعادل: ${fmt(t.net * num(inv.rate))} ${cur()})\n`;
  else if (oldOn()) s += `(بالقديم: ${oldAmt(t.net)})\n`;
  s += `الدفع: ${inv.pay === 'cash' ? 'نقدي' : 'آجل'}\n`;
  // موبايل المندوب: ما منطلّع حساب الزبون — بس قديش باقي من هالفاتورة (عليه أو إله)
  if (a && !isWalkin(a.id) && isSeller() && inv.type === 'sale' && inv.pay === 'credit') {
    const netB = r2(t.net * docRate(inv)), paidB = r2(paidBase(inv)), rest = r2(netB - paidB);
    const o = x => (oldOn() ? ` (بالقديم ${oldAmt(x)})` : '');
    s += `————————\nالدفعة: ${fmt(paidB)}${o(paidB)}\n` + (Math.abs(rest) < 0.01 ? '*الفاتورة مدفوعة كاملة*\n'
      : `*${rest > 0 ? 'الباقي عليكم من هذه الفاتورة' : 'الباقي لكم (زيادة دفعة)'}: ${fmt(Math.abs(rest))} ${cur()}*${o(Math.abs(rest))}\n`);
  }
  if (a && !isSeller()) {
    const B = window.Receipt ? Receipt.balances(inv) : null;
    if (B) {
      const k = docRate(inv), netB = r2(t.net * k), sgn = ['sale', 'purchase'].includes(inv.type) ? 1 : -1;
      const paidB = inv.pay === 'cash' ? netB : paidBase(inv);
      const o = x => (oldOn() ? ` (قديم ${oldAmt(x)})` : '');
      s += `————————\nالحساب القديم: ${fmt(B.before)}${o(B.before)}\nكامل الحساب: ${fmt(B.after + paidB * sgn)}${o(B.after + paidB * sgn)}\nالدفعة: ${fmt(paidB)}${o(paidB)}\n*رصيد الحساب الحالي: ${fmt(B.after)}*${o(B.after)}\n`;
    }
  }
  return s + 'شكراً لتعاملكم معنا 🌹';
}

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
  if (Files.canShare([file])) {
    if (a) toast(`📤 اختر محادثة «${a.name}» من واتساب`);
    const r = await Files.share([file], pdf ? {} : { text: waCaption(kind, d) });
    if (r === 'shared') { if (onSent) onSent(); }
    else if (r !== 'cancel') { toast('تعذّرت مشاركة الصورة — ستُرسل نصاً', 1); waSend(a, waTextFor(kind, d), onSent); }
    return;
  }
  // جهاز ما بيدعم مشاركة الصور (متل الكمبيوتر): منزّل الصورة ومنفتح محادثة الزبون لترفقها
  Files.download(file);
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
