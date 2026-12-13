'use strict';
// دفتر — واتساب: نص الفاتورة والسند، رقم الزبون، والإرسال
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- واتساب ------------------------- */
/* يحوّل رقم سوري محلي (09xxxxxxxx) إلى صيغة دولية 9639xxxxxxxx */
const waPhone = raw => {
  let d = String(raw || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0') && d.length >= 9 && d.length <= 11) d = '963' + d.slice(1);   // رقم محلي سوري
  else if (d.length === 9 && d.startsWith('9')) d = '963' + d;
  return d.length >= 9 ? d : '';
};
const partyBal = a => natural(a, isGroup(a) ? rollAll()[a.id] : sums()[a.id]);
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
  let s = `${waHead()}\n${isR ? 'سند قبض' : 'سند دفع'} رقم ${documentDisplayNo(v)}\nالتاريخ: ${v.date}\n`;
  if (documentRef(v)) s += `المرجع الثابت: ${documentRef(v)}\n`;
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
  let s = `${waHead()}\n${INV_TYPES[inv.type]} رقم ${documentDisplayNo(inv)}\nالتاريخ: ${inv.date}\n${a ? 'السيد: ' + a.name + '\n' : ''}————————\n${lines}\n————————\n`;
  if (documentRef(inv)) s += `المرجع الثابت: ${documentRef(inv)}\n`;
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
