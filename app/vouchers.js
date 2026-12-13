'use strict';
// دفتر — السندات (قبض / دفع) والقيود اليومية
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- صفحة السند (قبض / دفع) ------------------------- */
// شريط «رصيده» مثبّت فوق (--vpt): بيضل مبيّن وقت التمرير ووقت الكيبورد
(() => {
  const vv = window.visualViewport || { offsetTop: 0, addEventListener: () => {} };
  const fit = () => {
    const r = document.documentElement.style, top = document.querySelector('.top');
    // تحت الشريط الأخضر، وإذا الكيبورد زحّط الشاشة لفوق: بأول الجزء المبيّن
    r.setProperty('--vpt', Math.max(top ? top.offsetHeight : 0, Math.round(vv.offsetTop)) + 'px');
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); addEventListener('resize', fit); fit();
})();
// حركات الحساب الأخيرة: + بتزيد رصيده (فاتورة مبيع للزبون)، − بتنقّصه (سند قبض)
function accMoves(a, n = 30) {
  const sign = a.type === 'asset' || a.type === 'expense' ? 1 : -1, out = [];
  for (const e of engine().entries) {
    const d = e.lines.filter(l => l.acc === a.id).reduce((s, l) => s + (l.dr - l.cr) * sign, 0);
    if (!d) continue;
    let label = 'قيد', no = e.no, note = '';
    if (e.src === 'invoice') { const i = db.invoices.find(x => x.id === e.ref); label = i ? INV_TYPES[i.type].replace('فاتورة ', '') : 'فاتورة'; no = i ? documentDisplayNo(i) : no; note = i && i.note || ''; }
    else if (e.src === 'voucher') { const v = db.vouchers.find(x => x.id === e.ref); label = v && v.type === 'payment' ? 'سند دفع' : 'سند قبض'; no = v ? documentDisplayNo(v) : no; note = v && v.note || ''; }
    else if (e.desc) note = e.desc;
    out.push({ date: e.date, label, no, amt: r2(d), note, src: e.src, ref: e.ref });
  }
  return out.slice(-n).reverse();
}
const balWord = (a, v) => (!v ? '' : (v > 0) === (a.type === 'asset' || a.type === 'expense') ? 'عليه' : 'له');
V.voucher = (id, q, view) => {
  const orig = id === 'new' ? null : db.vouchers.find(x => x.id === id);
  if (id !== 'new' && !orig) return go('#/vouchers');
  const editBaseline=orig?financialEditSnapshot('vouchers',id):null;
  let type = orig ? orig.type : q.type === 'payment' ? 'payment' : 'receipt';
  // «💵 دفعة من زبون»: نفس الصفحة بس للزباين وقبض بس
  const custMode = q.mode === 'cust' && type === 'receipt', mq = custMode ? '&mode=cust' : '';
  const others = custMode ? customers().filter(a => !isWalkin(a.id) || (orig && orig.acc === a.id))
    : postable().filter(a => !isUnder(a.id, 'cashGroup') && a.id !== 'inventory' && (!isWalkin(a.id) || (orig && orig.acc === a.id)));
  let accId = orig ? orig.acc : q.acc || '';
  // نسخة للتعديل: السند المحفوظ ما بيتغيّر إلا لما تكبس «حفظ»
  const v = orig ? { ...orig } : { date: today(), amount: '', cur: 'base', rate: db.settings.rate || '', note: '', cashAcc: cashAccounts()[0]?.id || '' };
  const fxEnabled=!isSeller() && db.settings.realizedFx==='1';
  let fxSource=validFxSettlement(orig)?.invoiceId || '';
  if (!orig) reserveNo(type);
  const boxes = cashAccounts();
  const draw = () => {
    const a = acc(accId), no = orig ? documentDisplayNo(orig) : 'جديد';
    const moves = a ? accMoves(a) : [];
    const bal = a ? partyBal(a) : 0;
    const isR = type === 'receipt';
    view.innerHTML = `
    <div class="vp ${isR ? 'is-r' : 'is-p'}">
    <div class="vp-head${custMode ? '' : ' solo'}">${custMode ? '<h1 class="vp-title">💵 دفعة من زبون</h1>' : ''}${a ? `<div class="vp-bar${balWord(a, bal) === 'عليه' ? ' owe' : ''}"><span><small>رصيده</small><b>${fmt(Math.abs(bal))} ${esc(cur())}</b>${bal ? `<em class="${balWord(a, bal) === 'عليه' ? 'down' : 'up'}">${balWord(a, bal)}</em>` : ''}${bal && oldOn() ? `<small class="vp-bar-old">بالقديم: ${oldAmt(Math.abs(bal))}</small>` : ''}</span></div>` : ''}</div>
    ${custMode ? '' : `<div class="vp-seg">
      <button type="button" class="${isR ? 'on' : ''}" data-act="type" data-id="receipt">📥 سند قبض</button>
      <button type="button" class="${!isR ? 'on' : ''}" data-act="type" data-id="payment">📤 سند دفع</button>
    </div>`}
    <div class="vp-card">
      <div class="vp-top"><span class="vp-no">${orig ? `رقم <b>${esc(no)}</b>` : `<b>${custMode ? 'دفعة جديدة' : 'سند جديد'}</b>`}</span><input name="date" type="date" value="${esc(v.date)}" aria-label="التاريخ"></div>
      <small class="vp-lbl">${custMode ? 'الزبون' : isR ? 'استلمنا من' : 'دفعنا إلى'}</small>
      <div class="vp-acc">
        <button type="button" class="vp-name" data-act="pick">${a ? `<i>${esc((a.name || '؟').trim().charAt(0))}</i><span>${esc(a.name)}</span>` : `<i>👤</i><span class="muted">${custMode ? 'اختر الزبون…' : 'اختر الحساب…'}</span>`}</button>
        <button type="button" class="vp-ic" data-act="more" aria-label="عمليات أخرى">⋯</button>
      </div>
      <small class="vp-lbl">المبلغ</small>
      <div class="vp-amt">
        <input name="amount" type="number" step="any" inputmode="decimal" placeholder="0" value="${esc(v.amount)}">
        <select name="cur" aria-label="العملة">${[['base', cur()], ['fx', FX().sym]].map(([k, l]) => `<option value="${k}"${v.cur === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <button type="button" class="vp-ic calc" data-act="calc" aria-label="آلة حاسبة">${ico('calc')}</button>
      </div>
      <input name="rate" class="vp-in" type="number" step="any" inputmode="decimal" placeholder="سعر الصرف (${esc(cur())} لكل 1 ${esc(FX().sym)})" value="${esc(v.rate)}" ${v.cur === 'fx' ? '' : 'hidden'}>
      <small class="vp-old" id="vpOld"></small>
      ${fxEnabled || validFxSettlement(orig) ? field({k:'fxSource',l:'تسديد فاتورة أجنبية (اختياري)',t:'select',opts:[['','— سند عادي —'],...db.invoices.filter(d=>d.cur==='fx' && d.pay==='credit' && d.party===accId && d.type===(isR?'sale':'purchase')).map(d=>[d.id,'رقم '+documentDisplayNo(d)+' — '+d.date])]},fxSource) : ''}
      ${validFxSettlement(orig) ? '<p class="ok">فرق الصرف مثبت في قيد مستقل؛ لا يمكن تعديل بياناته المالية.</p>' : ''}
      <input name="note" class="vp-in" placeholder="📝 ملاحظات (اختياري)" value="${esc(v.note || '')}">
      ${boxes.length > 1 ? `<select name="cashAcc" class="vp-in">${boxes.map(bx => `<option value="${bx.id}"${v.cashAcc === bx.id ? ' selected' : ''}>💰 ${isR ? 'إلى' : 'من'}: ${esc(bx.name)}</option>`).join('')}</select>` : ''}
      <button type="button" class="vp-save" data-act="save">💾 ${orig ? 'حفظ التعديلات' : custMode ? 'حفظ الدفعة' : 'حفظ السند'}</button>
      ${orig ? '' : '<button type="button" class="vp-save wa" data-act="saveWa">💾 حفظ وإرسال عبر واتساب 🟢</button>'}
      <div class="vp-acts">
        ${orig ? `<button type="button" class="wa" data-act="wa">🟢 إرسال عبر واتساب</button><button type="button" data-act="share">📤 مشاركة وطباعة</button><button type="button" data-act="another">🆕 ${custMode ? 'دفعة جديدة' : 'سند جديد'}</button>` : ''}
        ${orig ? '<button type="button" class="red" data-act="del">🗑 حذف</button>' : ''}
      </div>
    </div>
    ${a ? `<div class="vp-hist-h"><span>الحركات الأخيرة</span><span class="vp-hist-l">${isUnder(a.id, 'customers') && balWord(a, bal) === 'عليه' ? '<button type="button" data-act="settle">✅ تصفية الحساب</button>' : ''}<a href="#/report/statement?acc=${esc(a.id)}">كشف الحساب ←</a></span></div>
    <div class="vp-hist">${moves.length ? moves.map(m => `
      <button type="button" class="vp-mv" data-act="openMv" data-id="${esc(m.src + ':' + m.ref)}">
        <i class="${m.amt >= 0 ? 'down' : 'up'}">${m.amt >= 0 ? '↑' : '↓'}</i>
        <span class="vp-mv-t"><b>${esc(m.label)} <small>#${esc(m.no)}</small></b><small>${esc(m.date)}${m.note ? ' · ' + esc(m.note) : ''}</small></span>
        <span class="vp-mv-a ${m.amt >= 0 ? 'down' : 'up'}">${m.amt > 0 ? '+' : ''}${fmt(m.amt)}</span>
      </button>`).join('') : '<p class="muted" style="text-align:center">لا توجد حركات</p>'}</div>
` : ''}
    </div>`;
    const am = $('[name=amount]', view), cu = $('[name=cur]', view), rt = $('[name=rate]', view), old = $('#vpOld', view);
    const upd = () => {
      const x = num(am.value), fx = cu.value === 'fx', R = num(rt.value), base = fx ? x * R : x;
      rt.hidden = !fx;
      old.textContent = !x ? '' : fx && !R ? 'اكتب سعر الصرف' : `${fx ? `= ${fmt(r2(base))} ${cur()} — ` : ''}${oldOn() ? 'بالعملة القديمة: ' + oldAmt(base) : ''}`;
    };
    view.oninput = view.onchange = () => { v.date = $('[name=date]', view).value; v.amount = am.value; v.cur = cu.value; v.rate = rt.value; v.note = $('[name=note]', view).value; const bx = $('[name=cashAcc]', view); if (bx) v.cashAcc = bx.value; const fx=$('[name=fxSource]',view); if(fx) fxSource=fx.value; upd(); };
    upd();
  };
  const pick = () => {
    modal('👤 اختر الحساب', `<input class="search" id="ppQ" placeholder="🔎 ابحث بالاسم أو الهاتف" autocomplete="off" style="margin-bottom:8px">
      <div id="ppList" class="pp-list">${others.map(a => `<button type="button" class="pp-item" data-id="${a.id}" data-name="${esc(normAr((a.name || '') + ' ' + (a.phone || '')))}"><b>${esc(a.name)}</b>${a.phone ? `<small>${esc(a.phone)}</small>` : ''}</button>`).join('')}</div>`);
    const d = $('#dlg'), qq = $('#ppQ', d);
    qq.oninput = () => { const t = normAr(qq.value.trim()); $$('.pp-item', d).forEach(b => (b.style.display = !t || b.dataset.name.includes(t) ? '' : 'none')); $('#ppList', d).scrollTop = 0; };
    $('#ppList', d).onclick = e => { const b = e.target.closest('.pp-item'); if (!b) return; accId = b.dataset.id; d.close(); draw(); };
    setTimeout(() => qq.focus(), 100);
  };
  // 🟢 إرسال السند للزبون عالواتساب (المندوب: بيطلب من المدير يبعته متل الفاتورة)
  const sendWa = d => (isSeller() ? repWaAsk('vouchers', d) : waSendDoc('vouchers', d));
  const doSave = async (andWa, target) => {
    if (!canSaveDocument()) return;
    if(orig && !financialEditCurrent('vouchers',id,editBaseline)) return;
    const amount = r2(num(v.amount)), R = num(v.rate);
    if (!accId) { toast('اختر الحساب', 1); return pick(); }
    if (amount <= 0) return toast('أدخل مبلغاً صحيحاً', 1);
    if (v.cur === 'fx' && R <= 0) return toast('أدخل سعر الصرف', 1);
    if (!v.cashAcc) return toast('لا يوجد صندوق', 1);
    const o = { date: v.date, amount, acc: accId, cashAcc: v.cashAcc, note: v.note || '', cur: v.cur, rate: v.cur === 'fx' ? R : '' };
    if (orig && validFxSettlement(orig) && (!validFxSettlement({...orig,...o,type}) || fxSource!==orig.fxSettlement.invoiceId))
      return toast('لا يمكن تغيير سند تسوية مثبت؛ استخدم قيداً تصحيحياً',1);
    if (orig && !validFxSettlement(orig) && fxSource) return toast('تسوية الصرف متاحة للسندات الجديدة فقط',1);
    if (!orig && fxSource) {
      try { o.fxSettlement=makeFxSettlement({...o,type},fxSource); ensureFxAccounts(); }
      catch(e) { return toast(e.message,1); }
    }
    let sv = orig;
    // تغيّر نوع السند (قبض ↔ دفع): بياخد رقم جديد من سلسلة النوع الجديد (حتى ما يتكرر)
    if (orig) { const nt = orig.type !== type; if (nt) { delete orig.nl; } Object.assign(orig, o, { type }, nt ? newNo(type) : {}); }
    else db.vouchers.push(sv = { id: uid(), type, ...newNo(type), created: Date.now(), ...o });
    if (!(await saveConfirmed())) return;
    toast(`✅ حُفظ ${type === 'receipt' ? 'سند القبض' : 'سند الدفع'} رقم ${sv.no}`);
    leaveGuard = null;
    go(target || '#/voucher/' + sv.id + (custMode ? '?mode=cust' : ''));
    if (andWa) sendWa(sv);
  };
  onAct(view, {
    type: t => { if (orig && orig.type !== t && type === orig.type && !confirm('تغيير نوع السند؟ (سيأخذ رقماً جديداً)')) return; type = t; reserveNo(t); draw(); },
    reset: () => go('#/voucher/new?type=' + type + mq + (accId ? '&acc=' + accId : '')),
    pick, save: () => doSave(false), saveWa: () => doSave(true),
    wa: () => (orig ? sendWa(orig) : toast('احفظ السند أولاً', 1)),
    stmt: () => (accId ? go('#/report/statement?acc=' + accId) : pick()),
    more: () => {
      const a = acc(accId); if (!a) return pick();
      modal('⋯ عمليات أخرى — ' + a.name, `<div class="share-grid">
        <button type="button" data-m="stmt">📄 كشف حساب</button>
        <button type="button" data-m="wa">💬 رصيده عبر واتساب</button>
        ${isUnder(a.id, 'customers') ? '<button type="button" data-m="debt">💳 إضافة دين</button>' : ''}
        <button type="button" data-m="pick">👤 حساب آخر</button></div>`);
      const d = $('#dlg');
      $$('[data-m]', d).forEach(b => (b.onclick = () => {
        d.close(); const m = b.dataset.m;
        if (m === 'stmt') go('#/report/statement?acc=' + a.id);
        else if (m === 'wa') waSend(a, waBalanceText(a));
        else if (m === 'debt') addDebt(a.id);
        else pick();
      }));
    },
    calc: () => { $('[name=amount]', view).focus(); if (window.Calc) Calc.toggle(); },
    share: () => (orig ? voucherPrintAsk(orig) : toast('احفظ السند أولاً', 1)),
    another: () => go('#/voucher/new?type=' + type + mq),
    del: async () => { if (!canSaveDocument()) return; if (!financialEditCurrent('vouchers',id,editBaseline)) return; if (validFxSettlement(orig)) return toast('لا يمكن حذف تسوية صرف مثبتة؛ استخدم قيداً تصحيحياً',1); if (!confirm('حذف السند؟')) return; db.vouchers = db.vouchers.filter(x => x.id !== orig.id); if (!(await saveConfirmed())) return; toast('تم الحذف'); leaveGuard = null; go('#/vouchers'); },
    settle: () => settleDebt(accId),
    openMv: k => { const [src, ref] = k.split(':'); if (src === 'invoice') go('#/invoice/' + ref); else if (src === 'voucher' && ref !== (orig && orig.id)) go('#/voucher/' + ref); },
  });
  draw();
  // ما في طلعة من السند وفيه تعديلات ما انحفظت إلا بسؤال (حفظ / تراجع)
  const sigV = x => JSON.stringify([x.date, r2(num(x.amount)), x.cur || 'base', x.cur === 'fx' ? num(x.rate) : 0, String(x.note || '').trim(), x.cashAcc || '', x.acc, x.type]);
  leaveGuard = {
    dirty: () => {
      if (!document.body.contains(view) || !$('[name=amount]', view)) return false;
      if (!orig) return num(v.amount) > 0;
      return sigV({ ...v, acc: accId, type }) !== sigV(orig);
    },
    ask: target => {
      modal('⚠️ لم يُحفظ السند بعد', `<p style="margin:0;font-size:16px">${orig ? 'توجد تغييرات على هذا السند لم تُحفظ.' : 'كتبت سنداً ولم تحفظه.'}</p>`, {
        extra: `<button type="button" class="btn pri" id="lvSave">💾 ${orig ? 'حفظ التعديلات' : 'حفظ'}</button>
          <button type="button" class="btn red" id="lvDel">${orig ? '↩️ تراجع عن التعديلات' : '🗑 لا أريده'}</button>`,
      });
      const d = $('#dlg');
      $('[data-close]:not(.x)', d).textContent = 'رجوع للسند';
      $('#lvSave', d).onclick = () => { d.close(); doSave(false, target); };
      $('#lvDel', d).onclick = () => { d.close(); leaveGuard = null; go(target); };
    },
  };
};

/* ------------------------- السندات ------------------------- */
function voucherForm(v, type, preAcc, back) {
  const editId=v?.id,editBaseline=v?financialEditSnapshot('vouchers',editId):null;
  type = v ? v.type : type;
  const isR = type === 'receipt';
  const others = postable().filter(a => !isUnder(a.id, 'cashGroup') && a.id !== 'inventory' && (!isWalkin(a.id) || (v && v.acc === a.id)));
  const vals = v ? { cur: 'base', ...v } : { date: today(), acc: preAcc || '', cashAcc: cashAccounts()[0]?.id, amount: '', cur: 'base', rate: db.settings.rate || '' };
  if (!vals.rate) vals.rate = db.settings.rate || '';
  if (!v) reserveNo(type);
  const fl = [
    { k: 'date', l: 'التاريخ', t: 'date', req: 1 },
    { k: 'amount', l: 'المبلغ', t: 'number', req: 1 },
    { k: 'cur', l: 'العملة', t: 'select', opts: curOpts() },
    { k: 'rate', l: `سعر الصرف (${cur()} لكل 1 ${FX().sym})`, t: 'number' },
    { k: 'acc', l: isR ? 'مقبوض من (الحساب)' : 'مدفوع إلى (الحساب)', t: 'select', opts: accOpts(others, '— اختر الحساب —'), req: 1, full: 1 },
    { k: 'cashAcc', l: isR ? 'إلى الصندوق' : 'من الصندوق', t: 'select', opts: accOpts(cashAccounts()), req: 1 },
    { k: 'note', l: 'البيان', full: 1 },
  ];
  const f = modal((isR ? 'سند قبض' : 'سند دفع') + (v ? ' رقم ' + documentDisplayNo(v) : ' جديد'), fields(fl, vals) + '<p class="muted" id="vEq"></p>', {
    extra: v ? `<button type="button" class="btn wa" id="vWa">🟢 واتساب</button>${navigator.bluetooth ? '<button type="button" class="btn" id="vBt">🔵 بلوتوث</button>' : ''}<button type="button" class="btn" id="vRc">🧾 إيصال</button><button type="button" class="btn" id="vPrint">🖨 طباعة</button><button type="button" class="btn red" id="vDel">حذف</button>` : '',
    onSave: async d => {
      if (!canSaveDocument()) return false;
      if(v && !financialEditCurrent('vouchers',editId,editBaseline)) return false;
      const amount = r2(num(d.amount)), R = num(d.rate);
      if (amount <= 0) { toast('أدخل مبلغاً صحيحاً', 1); return false; }
      if (!d.acc) { toast('اختر الحساب', 1); return false; }
      if (d.cur === 'fx' && R <= 0) { toast('أدخل سعر الصرف', 1); return false; }
      const o = { date: d.date, amount, acc: d.acc, cashAcc: d.cashAcc, note: d.note, cur: d.cur, rate: d.cur === 'fx' ? R : '' };
      let nv = null;
      if (v && validFxSettlement(v) && !validFxSettlement({...v,...o})) return toast('لا يمكن تعديل بيانات تسوية صرف مثبتة',1), false;
      if (v) Object.assign(v, o); else db.vouchers.push(nv = { id: uid(), type, ...newNo(type), created: Date.now(), ...o });
      if (!(await saveConfirmed())) return false;
      toast('تم حفظ السند'); go(back || '#/vouchers?t=' + type);
      if (nv) setTimeout(() => voucherPrintAsk(nv, true), 80);
    },
  });
  const rateFld = $('[name=rate]', f).closest('.fld');
  const upd = () => {
    const fx = $('[name=cur]', f).value === 'fx', a = num($('[name=amount]', f).value), R = num($('[name=rate]', f).value);
    rateFld.style.visibility = fx ? 'visible' : 'hidden';
    const base = fx ? a * R : a;
    $('#vEq').textContent = ''; // المعادل صار تحت خانة المبلغ
  };
  f.oninput = f.onchange = upd; upd(); amountOldHint(f);
  if (v) {
    $('#vDel').onclick = async () => { if (!canSaveDocument()) return; if (!financialEditCurrent('vouchers',editId,editBaseline)) return; if (isSeller()) return toast('🔒 الحذف غير متاح في وضع البائع', 1); if (validFxSettlement(v)) return toast('لا يمكن حذف تسوية صرف مثبتة',1); if (!confirm('حذف السند؟')) return; db.vouchers = db.vouchers.filter(x => x.id !== v.id); if (!(await saveConfirmed())) return; $('#dlg').close(); route(); };
    $('#vPrint').onclick = () => { $('#dlg').close(); printDoc(voucherHtml(v)); };
    const bt = $('#vBt'); if (bt) bt.onclick = () => { $('#dlg').close(); Receipt.printDirect(v); };
    $('#vRc').onclick = () => { $('#dlg').close(); Receipt.open(v); };
    $('#vWa').onclick = () => { $('#dlg').close(); waSendDoc('vouchers', v); };
  }
}
function voucherHtml(v) {
  const isR = v.type === 'receipt';
  return `<h3 class="ptitle">${isR ? 'سند قبض' : 'سند دفع'} رقم ${esc(documentDisplayNo(v))}</h3>
  ${documentRef(v) ? `<p class="muted">المرجع الثابت: <span dir="ltr">${esc(documentRef(v))}</span>${documentNumberHistory(v).length ? ` — الأرقام السابقة: ${esc(documentNumberHistory(v).join("، "))}` : ""}</p>` : ""}
  <table><tbody><tr><th>التاريخ</th><td>${esc(v.date)}</td></tr><tr><th>${isR ? 'استلمنا من' : 'دفعنا إلى'}</th><td>${esc(accName(v.acc))}</td></tr>
  <tr><th>المبلغ</th><td>${fmt(v.amount)} ${esc(docSym(v))} — بالعملة القديمة: ${oldAmt(v.amount * docRate(v))}</td></tr><tr><th>المبلغ كتابةً</th><td>${esc(moneyWords(v.amount, v))}</td></tr>
  ${v.cur === 'fx' ? `<tr><th>سعر الصرف</th><td>${fmt(v.rate)} — المعادل: ${fmt(v.amount * num(v.rate))} ${esc(cur())}</td></tr>` : ''}
  ${validFxSettlement(v) ? `<tr><th>المبلغ المسدّد من الفاتورة</th><td>${fmt(v.fxSettlement.appliedBase)} ${esc(cur())} — فرق الصرف ${fmt(r2(num(v.amount)*docRate(v)-v.fxSettlement.appliedBase))}</td></tr>` : ''}
  <tr><th>البيان</th><td>${esc(v.note || '')}</td></tr><tr><th>${isR ? 'إلى الصندوق' : 'من الصندوق'}</th><td>${esc(accName(v.cashAcc))}</td></tr></tbody></table>
  <div class="psign"><span>${isR ? 'توقيع الدافع' : 'توقيع المستلم'}</span><span>توقيع المحاسب</span></div>`;
}
function sellerVouchers(q, view) {
  const list = db.vouchers.filter(v => v.type === 'receipt' && v.rep === myRep()).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const rows = list.map(v => `<tr data-act="open" data-id="${esc(v.id)}"><td class="n">${esc(v.no)}<br><small>${esc(documentSeries(v))}</small></td><td class="n">${esc(v.date)}</td><td>${esc(accName(v.acc))}${waBadge(v)}</td><td class="n">${fmt(v.amount)} <small class="muted">${esc(docSym(v))}</small></td></tr>`).join('');
  view.innerHTML = head('📥 سندات القبض — ' + esc(myRep()), '<button class="btn pri" data-act="new">📥 قبض من زبون</button>') +
    `<div class="card">${table(['الرقم', 'التاريخ', 'الزبون', 'المبلغ'], rows)}</div>`;
  onAct(view, {
    new: () => sellerReceipt(),
    open: id => { const v = list.find(x => x.id === id); if (v) voucherPrintAsk(v); },
  });
  if (q.new) { history.replaceState(null, '', '#/vouchers'); sellerReceipt(); }
}
// تحت خانة المبلغ: المعادل بالعملة القديمة (وبالليرة إذا المبلغ بالدولار) — بيتحدّث وإنت عم تكتب
function amountOldHint(f) {
  const am = $('[name=amount]', f); if (!am) return () => {};
  const h = document.createElement('div'); h.className = 'amt-old'; am.closest('.fld').appendChild(h);
  const upd = () => {
    const a = num(am.value), fx = ($('[name=cur]', f) || {}).value === 'fx', R = num(($('[name=rate]', f) || {}).value);
    const base = fx ? a * R : a;
    h.textContent = !a ? '' : fx && !R ? 'اكتب سعر الصرف' : `${fx ? `= ${fmt(r2(base))} ${cur()} — ` : ''}بالعملة القديمة: ${oldAmt(base)}`;
  };
  f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  return upd;
}
// طباعة السند: بلوتوث مباشر (إيصال حراري بالجديد والقديم) أو طرق تانية
function voucherPrintAsk(v, fresh) {
  const f = modal((fresh ? '✓ حُفظ ' : '') + (v.type === 'receipt' ? 'سند قبض' : 'سند دفع') + ' رقم ' + documentDisplayNo(v), voucherHtml(v),
    { extra: `<button type="button" class="btn wa" id="vWa">🟢 واتساب</button>${navigator.bluetooth ? '<button type="button" class="btn pri" id="vBt">🔵 طباعة بلوتوث</button>' : ''}<button type="button" class="btn${navigator.bluetooth ? '' : ' pri'}" id="vRc">🧾 إيصال (طرق أخرى)</button><button type="button" class="btn" id="vA4">🖨 A4</button>` });
  const bt = $('#vBt', f); if (bt) bt.onclick = () => { $('#dlg').close(); Receipt.printDirect(v); };
  $('#vRc', f).onclick = () => { $('#dlg').close(); Receipt.open(v); };
  $('#vA4', f).onclick = () => { $('#dlg').close(); printDoc(voucherHtml(v)); };
  $('#vWa', f).onclick = () => { $('#dlg').close(); if (isSeller()) repWaAsk('vouchers', v); else waSendDoc('vouchers', v); };
}
// قبض من زبون (المندوب): المصاري بتنزل بصندوقه، وبلا ما يشوف رصيد الزبون
function sellerReceipt(preAcc) {
  const box = myBox(); if (!box) return toast(NO_BOX, 1);
  reserveNo('receipt@' + myRep());
  const cs = customers().filter(a => !isWalkin(a.id));
  const f = modal('📥 قبض من زبون', fields([
    { k: 'acc', l: 'الزبون', t: 'select', opts: accOpts(cs, '— اختر الزبون —'), req: 1, full: 1 },
    { k: 'amount', l: 'المبلغ', t: 'number', req: 1 },
    { k: 'cur', l: 'العملة', t: 'select', opts: curOpts() },
    { k: 'rate', l: `سعر الصرف (${cur()} لكل 1 ${FX().sym})`, t: 'number' },
    { k: 'note', l: 'البيان', full: 1 },
  ], { cur: 'base', rate: db.settings.rate || '', acc: preAcc || '' }) + `<p class="muted">💰 تُسجَّل في: <b>${esc(box.name)}</b></p>`, {
    saveText: 'حفظ القبض',
    onSave: async d => {
      if (!canSaveDocument()) return false;
      const amount = r2(num(d.amount)), R = num(d.rate);
      if (!d.acc) { toast('اختر الزبون', 1); return false; }
      if (amount <= 0) { toast('أدخل مبلغاً صحيحاً', 1); return false; }
      if (d.cur === 'fx' && R <= 0) { toast('أدخل سعر الصرف', 1); return false; }
      const rp = myRep();
      const v = { id: uid(), type: 'receipt', ...newNo('receipt@' + rp), date: today(), acc: d.acc, cashAcc: box.id, amount, cur: d.cur, rate: d.cur === 'fx' ? R : '', note: d.note || '', rep: rp, created: Date.now() };
      if (db.settings.waAuto === '1') v.waReq = Date.now();
      db.vouchers.push(v); if (!(await saveConfirmed())) return false; toast('✓ حُفظ سند القبض');
      setTimeout(() => { route(); voucherPrintAsk(v, true); }, 50);
    },
  });
  const sel = $('[name=acc]', f); if (typeof enhancePartySelect === 'function') enhancePartySelect(sel);
  amountOldHint(f);
  const rateFld = $('[name=rate]', f).closest('.fld');
  const upd = () => { rateFld.style.visibility = $('[name=cur]', f).value === 'fx' ? 'visible' : 'hidden'; };
  f.onchange = upd; upd();
}
V.vouchers = (id, q, view) => {
  if (isSeller()) return sellerVouchers(q, view);
  const t = isSeller() ? 'receipt' : q.t === 'payment' ? 'payment' : q.t === 'receipt' ? 'receipt' : 'all';
  const list = db.vouchers.filter(v => t === 'all' || v.type === t).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const rows = list.map(v => `<tr data-act="open" data-id="${esc(v.id)}"><td class="n">${esc(v.no)}<br><small>${esc(documentSeries(v))}</small></td><td><span class="badge ${v.type === 'receipt' ? 'sale' : 'purchaseReturn'}">${v.type === 'receipt' ? 'قبض' : 'دفع'}</span></td>
    <td class="n">${esc(v.date)}</td><td>${esc(accName(v.acc))}</td><td>${esc(v.note || '')}</td><td class="n">${fmt(v.amount)} <small class="muted">${esc(docSym(v))}</small></td></tr>`).join('');
  const tab = (k, l) => `<a href="#/vouchers?t=${k}" class="${t === k ? 'on' : ''}">${l}</a>`;
  view.innerHTML = head('سندات القبض والدفع', `<button class="btn pri" data-act="new" data-id="receipt">📥 سند قبض</button><button class="btn" data-act="new" data-id="payment">📤 سند دفع</button>`) +
    `<div class="tabs">${tab('all', 'الكل')}${tab('receipt', 'سندات القبض')}${tab('payment', 'سندات الدفع')}</div>
    <div class="card">${table(['الرقم', 'النوع', 'التاريخ', 'الحساب', 'البيان', 'المبلغ'], rows)}</div>`;
  onAct(view, {
    new: type => go('#/voucher/new?type=' + type),
    open: id => go('#/voucher/' + id),
  });
  if (q.new) go(`#/voucher/new?type=${q.new === 'payment' ? 'payment' : 'receipt'}${q.acc ? '&acc=' + encodeURIComponent(q.acc) : ''}`);
};

/* ------------------------- القيود اليومية ------------------------- */
const SRC = { manual: 'يدوي', invoice: 'فاتورة', voucher: 'سند', stock: 'مستودع', transfer: 'نقل بضاعة' };
V.journal = (id, q, view) => {
  const s = q.src || 'all';
  const list = engine().entries.filter(e => s === 'all' || e.src === s).slice().reverse().slice(0, 500);
  const rows = list.map(e => {
    const amt = e.lines.reduce((x, l) => x + l.dr, 0);
    const lines = e.lines.map(l => `<div class="muted" style="font-size:12.5px">${l.dr ? 'من ح/ ' : '&nbsp;&nbsp;&nbsp;&nbsp;إلى ح/ '}${esc(accName(l.acc))} — ${fmt(l.dr || l.cr)}</div>`).join('');
    return `<tr data-act="open" data-id="${esc(e.id)}"><td class="n">${esc(e.date)}</td><td><span class="badge">${SRC[e.src]}</span> ${esc(e.no)}</td><td>${esc(e.desc)}${lines}</td><td class="n">${fmt(amt)}</td></tr>`;
  }).join('');
  const tab = (k, l) => `<a href="#/journal?src=${k}" class="${s === k ? 'on' : ''}">${l}</a>`;
  view.innerHTML = head('القيود اليومية', `<a class="btn pri" href="#/entry/new">+ قيد يدوي</a>`) +
    `<div class="tabs">${tab('all', 'الكل')}${tab('manual', 'يدوية')}${tab('invoice', 'من الفواتير')}${tab('voucher', 'من السندات')}</div>
     <p class="muted">القيود الناتجة عن الفواتير والسندات تُولَّد تلقائياً — لتعديلها عدّل الفاتورة أو السند نفسه.</p>
     <div class="card">${table(['التاريخ', 'المصدر/الرقم', 'البيان', 'المبلغ'], rows)}</div>`;
  onAct(view, {
    open: id => {
      const e = engine().entries.find(x => x.id === id);
      if (!e) return;
      if (e.src === 'manual') go('#/entry/' + e.id);
      else if (e.src === 'invoice') go('#/invoice/' + e.ref);
      else if (e.src === 'voucher') go('#/voucher/' + e.ref);
      else go('#/items');
    },
  });
};
V.entry = (id, q, view) => {
  const orig = id === 'new' ? null : db.entries.find(e => e.id === id);
  if (id !== 'new' && !orig) return go('#/journal');
  const en = orig ? clone(orig) : { date: today(), desc: '', lines: [{ acc: '', dr: '', cr: '', note: '' }, { acc: '', dr: '', cr: '', note: '' }] };
  if (!orig) reserveNo('entry');
  const aOpts = accOpts(postable(), '— اختر الحساب —');
  view.innerHTML = head(orig ? `قيد يومية رقم ${esc(orig.no)}` : 'قيد يومية جديد', `${orig ? `<button class="btn red" data-act="del">حذف</button>` : ''}<a class="btn" href="#/journal">رجوع</a>`) + `
  <div class="card">
    <div class="grid4">${field({ k: 'date', l: 'التاريخ', t: 'date', req: 1 }, en.date)}<div class="fld" style="grid-column:span 3"><span>البيان</span><input name="desc" value="${esc(en.desc)}"></div></div>
    <div class="tbl" style="margin-top:14px"><table class="lines"><thead><tr><th>#</th><th>الحساب</th><th>مدين</th><th>دائن</th><th>ملاحظة</th><th></th></tr></thead><tbody id="ln"></tbody>
    <tfoot><tr><td></td><td>المجموع</td><td class="n" id="tDr"></td><td class="n" id="tCr"></td><td colspan="2" id="tDiff" class="diff"></td></tr></tfoot></table></div>
    <button class="btn" data-act="addLine" style="margin-top:8px">+ سطر</button>
    <div class="form-actions"><button class="btn pri big" data-act="save">💾 حفظ القيد</button></div>
  </div>`;
  const totals = () => {
    const dr = en.lines.reduce((s, l) => s + num(l.dr), 0), cr = en.lines.reduce((s, l) => s + num(l.cr), 0), df = r2(dr - cr);
    $('#tDr', view).textContent = fmt(dr); $('#tCr', view).textContent = fmt(cr);
    const t = $('#tDiff', view); t.textContent = df ? 'الفرق: ' + fmt(df) : 'القيد متوازن ✓'; t.className = 'diff ' + (df ? 'bad' : 'ok');
  };
  const draw = () => {
    $('#ln', view).innerHTML = en.lines.map((l, i) => `<tr data-i="${i}"><td>${i + 1}</td><td><select data-f="acc">${optsHtml(aOpts, l.acc)}</select></td>
      <td><input data-f="dr" type="number" step="any" inputmode="decimal" value="${esc(l.dr || '')}" placeholder="مدين"></td>
      <td><input data-f="cr" type="number" step="any" inputmode="decimal" value="${esc(l.cr || '')}" placeholder="دائن"></td>
      <td><input data-f="note" value="${esc(l.note || '')}" placeholder="ملاحظة"></td>
      <td><button class="mini red" data-act="rm" data-id="${i}">✕</button></td></tr>`).join('');
    totals();
  };
  view.oninput = view.onchange = e => {
    const tr = e.target.closest('#ln tr'); if (!tr || !e.target.dataset.f) return;
    const l = en.lines[tr.dataset.i], f = e.target.dataset.f; l[f] = e.target.value;
    if (f === 'dr' && num(l.dr)) { l.cr = ''; $('[data-f=cr]', tr).value = ''; }
    if (f === 'cr' && num(l.cr)) { l.dr = ''; $('[data-f=dr]', tr).value = ''; }
    totals();
  };
  onAct(view, {
    addLine: () => { en.lines.push({ acc: '', dr: '', cr: '', note: '' }); draw(); },
    rm: i => { en.lines.splice(+i, 1); draw(); },
    del: async () => { if (!canSaveDocument() || !confirm('حذف القيد؟')) return; db.entries = db.entries.filter(x => x.id !== orig.id); if (await saveConfirmed()) go('#/journal'); },
    save: async () => {
      if (!canSaveDocument()) return;
      const lines = en.lines.filter(l => l.acc && (num(l.dr) || num(l.cr))).map(l => ({ acc: l.acc, dr: r2(num(l.dr)), cr: r2(num(l.cr)), note: l.note || '' }));
      if (lines.length < 2) return toast('القيد يحتاج سطرين على الأقل', 1);
      const dr = r2(lines.reduce((s, l) => s + l.dr, 0)), cr = r2(lines.reduce((s, l) => s + l.cr, 0));
      if (dr !== cr) return toast('القيد غير متوازن: مجموع المدين لا يساوي مجموع الدائن', 1);
      const date = $('[name=date]', view).value, desc = $('[name=desc]', view).value.trim();
      if (!date) return toast('أدخل التاريخ', 1);
      if (orig) Object.assign(orig, { date, desc, lines });
      else db.entries.push({ id: uid(), ...newNo('entry'), date, desc, lines });
      if (!(await saveConfirmed())) return;
      toast('تم حفظ القيد'); go('#/journal?src=manual');
    },
  });
  draw();
};
