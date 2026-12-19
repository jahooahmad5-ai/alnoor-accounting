'use strict';
// دفتر — شاشة الفاتورة: سياسة السعر وذاكرة الزبون — آخر سعر بعناه لهالزبون بكل مادة، وشو بيشتري عادةً (لترتيب البحث)
// بتستعملها شاشة الفاتورة (V.invoice بـ app/invoices.js) — كل فاتورة مفتوحة إلها نسخة
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

function invPrices(orig, sideSale, val) {
  // سعر المبيع: آخر سعر بعناه لهالزبون بنفس المادة، وإذا ما في منرجع لسعر بطاقة المادة
  // سياسة التسعير: آخر سعر مبيع لهالزبون بهالمادة — وإذا ما في (أو «زبون عام») سعر بطاقة المادة
  // (مرتجع المبيع بياخد آخر سعر مبيع للزبون)
  let lfKey = '', lfMap = null, hMap = null;
  // سجل مبيعات الزبون بيتبني مرة وحدة (لكل زبون/عدد فواتير): آخر سعر لكل مادة (lfMap)
  // + كم مرة اشتراها وآخر مرة (hMap) ← لترتيب البحث: مواد الزبون بتطلع أول
  const loadLf = party => {
    const key = party + '|' + db.invoices.length;
    if (lfKey === key) return;
    lfKey = key; lfMap = new Map(); hMap = new Map();
    for (const d of db.invoices) {
      if (d.type !== 'sale' || d.party !== party || (orig && d.id === orig.id)) continue;
      const k = (d.date || '') + String(d.created || 0).padStart(15, '0'), seen = new Set();
      for (const l of d.lines) {
        if (!seen.has(l.item)) { // المادة بتنحسب مرة وحدة بالفاتورة (حتى لو انكررت بسطرين)
          seen.add(l.item);
          const h = hMap.get(l.item);
          if (!h) hMap.set(l.item, { n: 1, k, d: d.date || '' });
          else { h.n++; if (k > h.k) { h.k = k; h.d = d.date || ''; } }
        }
        if (!num(l.price)) continue;
        const b = lfMap.get(l.item);
        if (!b || k > b.k) lfMap.set(l.item, { k, p: num(l.price) * docRate(d), c: num(d.created) });
      }
    }
  };
  const lastFor = (party, itemId) => {
    if (!sideSale || !party || isWalkin(party)) return 0;
    loadLf(party);
    const b = lfMap.get(itemId);
    return b ? r2(b.p) : 0;
  };
  // مشتريات الزبون الحالي: المادة ← { n: بكم فاتورة اشتراها، d: تاريخ آخر مرة } — بس بفاتورة بيع/مرتجع لزبون مو «عام»، غير هيك null
  const custHist = () => { const p = val('party'); if (!sideSale || !p || isWalkin(p)) return null; loadLf(p); return hMap; };
  const times = n => (n === 1 ? 'مرة وحدة' : n === 2 ? 'مرتين' : n <= 10 ? `${n} مرات` : `${n} مرة`);
  const agoTxt = d => {
    const n = d ? Math.round((Date.parse(today()) - Date.parse(d)) / 864e5) : NaN;
    return !(n >= 0) ? '' : n === 0 ? 'اليوم' : n === 1 ? 'أمس' : n === 2 ? 'قبل يومين' : n <= 10 ? `قبل ${n} أيام` : n < 60 ? `قبل ${n} يوم` : d;
  };
  // آخر سعر للزبون بينفع بس إذا ضمن المسموح (±15٪ عن سعر البطاقة) — غير هيك (السعر غلي أو غلطة) منرجع لسعر البطاقة
  // تعديل سعر المبيع بالبطاقة = سعر جديد لكل الزباين: آخر سعر للزبون بينحسب بس إذا كان بعد التعديل
  const custPrice = it => { const lp = lastFor(val('party'), it.id); if (lp && num(it.sellAt) && (lfMap.get(it.id)?.c || 0) < num(it.sellAt)) return 0; return lp && lp >= minSell(it) - 0.001 && (!num(it.sellPrice) || lp <= maxSell(it) + 0.001) ? lp : 0; };
  return { custHist, times, agoTxt, custPrice };
}
