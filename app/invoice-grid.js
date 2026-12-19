'use strict';
// دفتر — شاشة الفاتورة: شبكة المواد على الكمبيوتر والتابلت بالعرض (صورة، اسم، سعر، كمية)، مع «الأكثر مبيعاً» والمجموعات
// بتستعملها شاشة الفاتورة (V.invoice بـ app/invoices.js)
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

function invGrid(c) {
  const { view, inv, items, scanIn, mqPos, stockOf, toDoc, basePrice } = c;
  let posCat = '', posLim = 120, topIds = null;
  // الأكثر مبيعاً بآخر 60 يوم (بالكمية)
  const topSold = () => {
    if (topIds) return topIds;
    const from = daysAgo(60), q = {}, byId = new Map(items.map(x => [x.id, x]));
    for (const m of engine().moves) if (m.kind === 'sale' && m.date >= from) q[m.item] = (q[m.item] || 0) + num(m.out);
    return (topIds = Object.keys(q).filter(id => q[id] > 0 && byId.has(id) && !byId.get(id).hidden).sort((a, b) => q[b] - q[a]).slice(0, 24));
  };
  const visItems = () => items.filter(it => !it.hidden);
  const catList = () => {
    const vis = visItems(), out = [];
    if (topSold().length) out.push(['top', 'الأكثر مبيعاً', topSold().length]);
    out.push(['all', 'كل المواد', vis.length]);
    for (const g of grpKids(null)) { const ids = new Set(grpDesc(g.id)), n = vis.filter(it => ids.has(it.group)).length; if (n) out.push([g.id, g.name, n]); }
    if (out.length > 2) { const n = vis.filter(it => !it.group || !grp(it.group)).length; if (n) out.push(['none', 'بدون مجموعة', n]); }
    return out;
  };
  const tileList = () => {
    if (posCat === 'top') { const byId = new Map(items.map(x => [x.id, x])); return topSold().map(id => byId.get(id)).filter(Boolean); }
    const vis = visItems();
    if (posCat === 'all') return vis;
    if (posCat === 'none') return vis.filter(it => !it.group || !grp(it.group));
    const ids = new Set(grpDesc(posCat)); return vis.filter(it => ids.has(it.group));
  };
  const tileHtml = it => {
    const s = stockOf(it), low = s <= 0 || (num(it.minQty) > 0 && s <= num(it.minQty)), a = itAv(it), pr = toDoc(basePrice(it));
    return `<button type="button" class="pt" data-act="tile" data-id="${it.id}" title="${esc(it.name)} — المتوفر: ${fmt(s)} ${esc(it.unit || '')}">
      <span class="pt-img${a.img ? '' : ' ' + a.cls}"${a.img ? '' : ` data-l="${esc(a.l)}"`}>${a.img ? `<img src="${a.img}" alt="" loading="lazy">` : ''}<em class="${low ? 'low' : ''}">${ico('boxes')}<span dir="ltr">${fmt(s)}</span></em></span>
      <span class="pt-b"><b>${esc(it.name)}</b><span>${pr ? `${fmt(pr)} <small>${esc(docSym(inv))}</small>` : '<small>بلا سعر</small>'}</span></span>
    </button>`;
  };
  const renderGrid = () => {
    const g = $('#posGrid', view), c = $('#posCats', view), h = $('#ptH', view); if (!g) return;
    if (!mqPos.matches) { g.innerHTML = c.innerHTML = h.innerHTML = ''; return; }
    const cs = catList(); if (!cs.some(x => x[0] === posCat)) posCat = cs[0][0];
    c.innerHTML = cs.length > 1 ? cs.map(([k, l, n]) => `<button type="button" class="${k === posCat ? 'on' : ''}" data-act="posCat" data-id="${k}">${esc(l)} <small>${fmt(n)}</small></button>`).join('') : '';
    const list = tileList(), shown = list.slice(0, posLim);
    h.innerHTML = `<h3>${ico(posCat === 'top' ? 'trend' : 'boxes')} ${esc(cs.find(x => x[0] === posCat)[1])}</h3><small>اضغط على المادة لإضافتها إلى ${inv.type === 'sale' ? 'السلة' : 'الفاتورة'}، أو امسح الباركود</small>`;
    g.innerHTML = shown.length ? shown.map(tileHtml).join('') + (list.length > shown.length ? `<button type="button" class="btn pt-more" data-act="posMore">عرض المزيد (${fmt(list.length - shown.length)})</button>` : '')
      : `<div class="empty">${items.length ? 'لا توجد مواد في هذه المجموعة' : 'لا توجد مواد بعد — أضفها من «الأصناف والباركود»'}</div>`;
  };
  // تبديل الشاشة (كمبيوتر ↔ موبايل): «نقدي/آجل والدفعة» بتنتقل لرأس السلة، والشبكة بتنرسم بس على الكمبيوتر
  const posMode = () => {
    if (!view.contains(scanIn)) { if (invMqFn === posMode) invMqFn = null; return; }
    const pt = $('.pay-top', view);
    if (pt && mqPos.matches) { const side = $('.pos-side', view); if (pt.parentElement !== side) side.insertBefore(pt, $('.pos-scroll', view)); }
    else if (pt) { const sw = $('.search-wrap', view); if (pt.parentElement !== sw) sw.insertBefore(pt, $('.scan-row', sw)); }
    renderGrid();
  };
  return { renderGrid, posMode, gridCat: k => { posCat = k; posLim = 120; renderGrid(); }, gridMore: () => { posLim += 240; renderGrid(); } };
}
