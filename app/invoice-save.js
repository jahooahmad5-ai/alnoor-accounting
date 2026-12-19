'use strict';
// دفتر — شاشة الفاتورة: الحفظ — كل الفحوصات قبل ما تنحفظ الفاتورة (السعر، الحسم، الزبون العام، سقف الدين، بضاعة السيارة…)،
// وبعدين الحفظ نفسه والدفعة المربوطة فيها (سند قبض/دفع). بتستعملها شاشة الفاتورة (V.invoice بـ app/invoices.js)
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

function invSaver(c) {
  const { inv, orig, view, val, rate, toBase, sideSale, oldWkCredit, openMore, invLoc, st, boxList, dropDraft } = c;
  let savedAt = 0;
  const doSave = (andNew, print, target) => {
    if (Date.now() - savedAt < 2000) return; // منع الحفظ المكرر بكبستين ورا بعض
    const lines = inv.lines.filter(l => l.item && num(l.qty) > 0).map(l => ({ item: l.item, qty: num(l.qty), price: num(l.price), cp: num(l.cp), ...(l.vn ? { vn: l.vn } : {}) }));
    if (!lines.length) return toast('أضف مادة واحدة على الأقل بكمية صحيحة', 1);
    { const neg = lines.findIndex(l => l.price < 0); if (neg >= 0) return toast(`لا يمكن أن يكون السعر بالسالب: ${db.items.find(x => x.id === lines[neg].item)?.name || 'مادة'} — للتخفيض استعمل «الحسم»`, 1); }
    const pay = val('pay'), party = val('party'), cashAcc = val('cashAcc');
    if (sideSale && !party) { openMore(); const ps = $('[name=party]', view); ps.focus(); ps.scrollIntoView({ block: 'center' }); return toast(`يجب اختيار اسم العميل قبل الحفظ (للبيع المباشر اختر «${WALKIN_NAME}»)`, 1); }
    if (sideSale && isWalkin(party) && pay !== 'cash') return toast(oldWkCredit() ? `هذه فاتورة آجلة: اختر الزبون الصحيح بدل «${WALKIN_NAME}» ثم احفظ` : `«${WALKIN_NAME}» نقدي دائماً — لا يمكن البيع له بالآجل`, 1);
    if (pay === 'credit' && !party) return toast(`الفاتورة الآجلة تحتاج ${sideSale ? 'عميلاً' : 'مورداً'}`, 1);
    if (isSeller() && (pay === 'cash' || num(val('payment')) > 0) && !myBox()) return toast(NO_BOX, 1);
    if (pay === 'cash' && !cashAcc) return toast('اختر الصندوق', 1);
    if (!val('date')) return toast('أدخل التاريخ', 1);
    if (inv.cur === 'fx' && rate() <= 0) return toast('أدخل سعر الصرف للفاتورة', 1);
    // الحسم والإضافة: ما بيكونوا بالسالب، والحسم ما بيطلع أكبر من الفاتورة (بيخرب الكلفة والأرباح)
    {
      const gross = r2(lines.reduce((t, l) => t + l.qty * l.price, 0)), dsc = num(val('discount')), add = num(val('addition'));
      if (dsc < 0 || add < 0) return toast('لا يمكن أن يكون الحسم أو الإضافة بالسالب', 1);
      if (dsc > gross + add + 0.001) return toast(`الحسم (${fmt(dsc)}) أكبر من مجموع الفاتورة (${fmt(r2(gross + add))})`, 1);
    }
    // سعر المبيع ما بيزيد أكتر من 15٪ عن سعر المبيع ببطاقة المادة — ولا حتى إذا آخر سعر للزبون كان أعلى
    if (inv.type === 'sale') {
      const bad = inv.lines.findIndex(l => {
        const it = l.item && num(l.qty) > 0 && db.items.find(x => x.id === l.item), sp = it ? num(it.sellPrice) : 0;
        return sp > 0 && toBase(l.price) > maxSell(it) + 0.001;
      });
      if (bad >= 0) {
        const l = inv.lines[bad], it = db.items.find(x => x.id === l.item);
        const card = $(`.ln-card[data-i="${bad}"]`, view);
        if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('ln-bad'); setTimeout(() => card.classList.remove('ln-bad'), 4000); }
        return toast(`يجب تعديل سعر مبيع المادة أولاً: ${it.name} — سعرها بالبطاقة ${fmt(num(it.sellPrice))}، وأعلى سعر مسموح ${fmt(maxSell(it))} (${MAX_UP * 100}٪ زيادة)`, 1);
      }
    }
    // الحد الأدنى للسعر (بعد حسم الفاتورة): سعر المبيع بالبطاقة ناقص 15٪ (حتى لو طلع تحت سعر الشراء ما في مشكلة) —
    // المندوب ممنوع ينزل تحته، والمدير بيطلعله تأكيد
    if (inv.type === 'sale') {
      const gross = inv.lines.reduce((t, l) => t + (l.item ? num(l.qty) * num(l.price) : 0), 0);
      const f = gross > 0 ? (gross - num(val('discount')) + num(val('addition'))) / gross : 1;
      const lows = [];
      inv.lines.forEach((l, i) => {
        const it = l.item && num(l.qty) > 0 && db.items.find(x => x.id === l.item); if (!it) return;
        const eff = r2(toBase(num(l.price)) * f), min = num(it.sellPrice) > 0 ? minSell(it) : 0;
        if (min > 0 && eff < min - 0.001) lows.push({ i, it, eff, min, why: `سعر المبيع ناقص ${MAX_DOWN * 100}٪` });
      });
      if (lows.length) {
        const b = lows[0], card = $(`.ln-card[data-i="${b.i}"]`, view);
        if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('ln-bad'); setTimeout(() => card.classList.remove('ln-bad'), 4000); }
        const msg = lows.map(x => `• ${x.it.name}: ${fmt(x.eff)} — أقل من ${x.why} (${fmt(x.min)})`).join('\n');
        if (isSeller()) return toast(`🚫 لا يمكن البيع بأقل من ${fmt(b.min)}: ${b.it.name} — بعتها بـ ${fmt(b.eff)}${f < 1 ? ' (مع الحسم)' : ''}، وسعرها في البطاقة ${fmt(num(b.it.sellPrice))} (أقصى تخفيض ${MAX_DOWN * 100}٪)`, 1);
        if (!confirm(`⚠️ توجد مواد تُباع بأقل من سعرها:\n${msg}\n\nهل تريد الحفظ على هذا النحو؟`)) return;
      }
    }
    // مواد بلا سعر مبيع ببطاقتها: بياخد سعرها من فاتورة الزبون (وسعر الشراء = المبيع − 20٪ إذا ناقص)
    if (inv.type === 'sale') {
      const badI = inv.lines.findIndex(l => {
        const it = l.item && num(l.qty) > 0 && db.items.find(x => x.id === l.item); if (!it) return false;
        const t = { sellPrice: it.sellPrice, buyPrice: it.buyPrice }; fillPrices(t, toBase(l.price));
        return priceBad(t.sellPrice, t.buyPrice);
      });
      if (badI >= 0) {
        const l = inv.lines[badI], it = db.items.find(x => x.id === l.item), t = { sellPrice: it.sellPrice, buyPrice: it.buyPrice }; fillPrices(t, toBase(l.price));
        const card = $(`.ln-card[data-i="${badI}"]`, view);
        if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('ln-bad'); setTimeout(() => card.classList.remove('ln-bad'), 4000); }
        return toast(priceBadMsg(it.name, t.sellPrice, t.buyPrice) + ' — اضغط ✏️ بجانب المادة', 1);
      }
    }
    // سقف الدين: المندوب ما بيقدر يتجاوزه (وما منبيّنله الرصيد)، والمدير بيطلعله تأكيد
    if (inv.type === 'sale' && pay === 'credit' && party && !isWalkin(party)) {
      const pa = acc(party), lim = num(pa && pa.limit);
      if (lim > 0) {
        const g0 = lines.reduce((t, l) => t + l.qty * l.price, 0), nb = toBase(g0 - num(val('discount')) + num(val('addition')));
        let cb = partyBal(pa);
        if (orig && orig.party === party) cb -= (orig.pay === 'credit' ? invTotals(orig).net * docRate(orig) : 0) - paidBase(orig);
        const after = r2(cb + nb - toBase(num(val('payment'))));
        if (after > lim + 0.001) {
          if (isSeller()) return toast(`🚫 لا يمكن البيع بالآجل لـ ${pa.name}: الفاتورة تتجاوز سقف الدين المسموح له — اطلب من المدير`, 1);
          if (!confirm(`⚠️ ${pa.name} سيتجاوز سقف الدين (${fmt(lim)} ${cur()}) بـ ${fmt(r2(after - lim))} — رصيده بعد الفاتورة ${fmt(after)}\n\nهل تريد الحفظ على هذا النحو؟`)) return;
        }
      }
    }
    // سيارة المندوب: بيبيع أكتر من اللي معه؟ تنبيه (أو منع إذا المدير مختار هيك)
    if (invLoc !== SHOP && inv.type === 'sale') {
      const need = {}, had = {};
      inv.lines.forEach(l => { if (l.item && num(l.qty) > 0) need[l.item] = (need[l.item] || 0) + num(l.qty); });
      if (orig && locOf(orig) === invLoc) orig.lines.forEach(l => { had[l.item] = (had[l.item] || 0) + num(l.qty); });
      const over = Object.keys(need).map(id => ({ it: db.items.find(x => x.id === id), need: need[id], av: r2(((st[id] && st[id].loc[invLoc]) || 0) + (had[id] || 0)) }))
        .filter(x => x.it && x.need > x.av + 1e-9);
      if (over.length) {
        const msg = over.map(x => `• ${x.it.name}: بالفاتورة ${fmt(x.need)} — بالسيارة ${fmt(Math.max(0, x.av))}`).join('\n');
        const cn = invLoc.slice(4), c = cars()[cn] || {};
        if (isSeller() && c.block === '1') return toast(`🚫 ما معك كفاية بالسيارة:\n${msg}`, 1);
        if (!confirm(`⚠️ ${isSeller() ? 'هذه الكمية أكثر مما معك في السيارة' : `هذه الكمية أكثر مما في سيارة ${cn}`}:\n${msg}\n\nهل تريد المتابعة؟`)) return;
      }
    }
    // أسعار ناقصة ببطاقة المادة: منعبّيها بس بعد ما مرقت كل الفحوصات (إذا لغيت الحفظ ما بيتغيّر شي)
    if (inv.type === 'sale') lines.forEach(l => { const it = db.items.find(x => x.id === l.item); if (it) fillPrices(it, toBase(l.price)); });
    const out = { ...inv, date: val('date'), pay, party, cashAcc: pay === 'cash' ? cashAcc : '', cur: inv.cur, rate: inv.cur === 'fx' ? rate() : '', discount: num(val('discount')), addition: num(val('addition')), addNote: val('addNote').trim(), note: val('note'), lines };
    if (!orig) {
      // فواتير المندوب: معزولة بترقيم لحالها واسمه عليها
      if (isSeller()) out.rep = myRep();
      if (isSeller() && db.settings.waAuto === '1' && party && !isWalkin(party)) out.waReq = Date.now();
      delete out.nl; out.id = uid(); Object.assign(out, newNo(out.type + (out.rep ? '@' + out.rep : ''))); out.created = Date.now(); db.invoices.push(out);
    }
    else {
      // منلاقي الفاتورة برقمها (id) مش بالكائن — حتى لو المزامنة جدّدتها بالخلفية ما يضيع الحفظ
      const ix = db.invoices.findIndex(x => x.id === orig.id);
      if (ix >= 0) db.invoices[ix] = out; else db.invoices.push(out);
    }
    // الدفعة مع الفاتورة = سند قبض/دفع مربوط فيها
    const pv = pay === 'credit' && party ? r2(num(val('payment'))) : 0;
    const linked = db.vouchers.filter(v => v.inv === out.id);
    if (pv > 0) {
      const vt = ['sale', 'purchaseReturn'].includes(out.type) ? 'receipt' : 'payment';
      const o = { date: out.date, acc: party, amount: pv, note: `دفعة على ${INV_TYPES[out.type]} رقم ${out.no}`, cur: out.cur === 'fx' ? 'fx' : 'base', rate: out.cur === 'fx' ? out.rate : '' };
      // صندوق الدفعة: يلي اختاره المدير بخانة «صندوق الدفعة» — والمندوب دايماً صندوقه
      const box = !isSeller() && boxList.some(a => a.id === cashAcc) ? cashAcc : '';
      if (linked[0]) Object.assign(linked[0], o, { type: vt }, box ? { cashAcc: box } : {});
      else db.vouchers.push({ id: uid(), type: vt, ...newNo(vt + (out.rep ? '@' + out.rep : '')), cashAcc: (isSeller() ? myBox()?.id : null) || box || cashAccounts()[0]?.id || 'cash', created: Date.now() + 1, inv: out.id, ...(out.rep ? { rep: out.rep } : {}), ...o });
    }
    const keep = pv > 0 ? linked[0] : null;
    if (linked.some(v => v !== keep)) db.vouchers = db.vouchers.filter(v => v.inv !== out.id || v === keep);
    savedAt = Date.now();
    dropDraft();
    // سعر المستهلك ثابت للكل: أي تعديل عليه بالفاتورة بينحفظ ببطاقة المادة
    lines.forEach(l => { const it = db.items.find(x => x.id === l.item); if (it && num(l.cp)) { const b = r2(num(l.cp) * docRate(out)); if (b !== num(it.consumerPrice)) it.consumerPrice = b; } });
    save(); navigator.vibrate?.([60, 40, 60]); toast(`✅ انحفظت الفاتورة رقم ${out.no} — ${lines.length} مادة`);
    // حفظ وطباعة ← منرجع عالرئيسية | حفظ / حفظ التعديلات ← منضل بنفس الفاتورة وبنفس المكان
    leaveGuard = null;
    if (target) go(target);
    else if (print) go('#/');
    else if (andNew) go('#/invoice/new?type=' + out.type);
    else { keepScrollY = window.scrollY; go('#/invoice/' + out.id + '?saved=1'); }
    if (print && window.Receipt) Receipt.printDirect(out);
  };
  return doSave;
}
