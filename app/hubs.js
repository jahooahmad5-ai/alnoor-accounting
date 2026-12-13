'use strict';
// دفتر — صفحات الأقسام: المبيعات، المشتريات، المرتجعات، إدارة المخزون، الصندوق والحسابات
// كل صفحة: أرقام القسم بلمحة + كل عمليات القسم بنقرة وحدة + آخر الحركات
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

const hub = (href, icon, title, sub, cls = '') => `<a class="hub ${cls}" href="${href}"><i>${ico(icon)}</i><div><b>${title}</b><small>${sub}</small></div></a>`;
const hubHead = (title, sub, acts = '') => `<div class="ph hub-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="acts">${acts}</div></div>`;
const lastInv = (f, n = 8) => db.invoices.filter(f).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, n);
const hubInv = (list, empty) => list.length ? table(['الرقم', 'النوع', 'التاريخ', 'الطرف', 'الدفع', 'الصافي'], list.map(i => `<tr data-act="open" data-id="${esc(i.id)}"><td class="n">${esc(i.stockOnly?'—':i.no)}<br><small>${esc(documentSeries(i))}</small><small class="m-date">${esc(i.date.slice(5))}</small></td><td><span class="badge ${typeCls(i.type)}">${INV_TYPES[i.type] || ''}</span></td><td class="n">${esc(i.date)}</td>
  <td>${esc(accName(i.party) || (i.pay === 'cash' ? 'نقدي' : '—'))}${i.rep ? `<br><small class="badge rep">مندوب: ${esc(i.rep)}</small>` : ''}</td><td><span class="badge ${i.pay === 'cash' ? 'cash' : 'credit'}">${i.pay === 'cash' ? 'نقدي' : 'آجل'}</span></td><td class="n">${fmt(invTotals(i).net)} <small class="muted">${esc(docSym(i))}</small></td></tr>`).join(''), '', 'inv-mini hub-inv') : `<p class="muted hub-empty">${empty}</p>`;
const hubMoney = v => `<span dir="ltr">${fmt0(v)}</span> <small>${esc(cur())}</small>`;
// مجاميع فواتير نوع معيّن من تاريخ (بالعملة الأساسية)
const invSum = (type, from) => db.invoices.reduce((a, i) => (i.type === type && i.date >= from ? { v: a.v + invTotals(i).net * docRate(i), n: a.n + 1 } : a), { v: 0, n: 0 });

/* ------------------------- المبيعات ------------------------- */
V.sales = (id, q, view) => {
  const D = dashData(), R = rollAll(), cust = natural(acc('customers'), R.customers);
  const ym = `from=${D.mo}&to=${today()}`, avg = D.n.month ? (D.cash + D.credit) / D.n.month : 0, ob = outboxDocs().length;
  view.innerHTML = hubHead(`${ico('cart', 'lg')} المبيعات`, 'البيع، قبض الدفعات من الزبائن، ومتابعة ما بيع', `<a class="btn acc big" href="#/invoice/new?type=sale">${ico('plus')} فاتورة مبيع</a>`) + `
  <div class="dk-grid">
    ${dk({ l: 'مبيعات اليوم', i: 'cart', c: 'g', href: '#/report/dayprofit', v: hubMoney(D.today.s), s: D.yest.s ? `${dDelta(D.today.s, D.yest.s)} عن أمس` : `${D.n.today} فاتورة اليوم` })}
    ${dk({ l: 'مبيعات هذا الشهر', i: 'trend', c: 'b', href: `#/report/soldby?${ym}`, v: hubMoney(D.month.s), s: D.prev.s ? `${dDelta(D.month.s, D.prev.s)} عن الشهر الماضي` : `${D.n.month} فاتورة` })}
    ${dk({ l: 'متوسط الفاتورة — الشهر', i: 'receipt', c: 'p', href: '#/invoices?t=sale', v: hubMoney(r2(avg)), s: `${D.n.month} فاتورة · نقدي ${D.cashN} / آجل ${D.creditN}` })}
    ${dk({ l: 'ديون العملاء (لنا)', i: 'users', c: 'a', href: '#/debts', v: hubMoney(cust), s: 'اضغط لمتابعة الديون والتحصيل' })}
  </div>
  <div class="hub-grid">
    ${hub('#/invoice/new?type=sale', 'pos', 'فاتورة مبيع — نقطة البيع', 'باركود، سلة، نقدي أو آجل، وطباعة (F2)', 'main')}
    ${hub('#/voucher/new?type=receipt&mode=cust', 'in', 'دفعة من زبون', 'قبض مبلغ من زبون مع إيصال وواتساب')}
    ${hub('#/invoices?t=sale', 'receipt', 'فواتير المبيع', 'كل فواتير البيع مع البحث والمجاميع')}
    ${hub('#/invoice/new?type=saleReturn', 'return', 'مرتجع مبيع', 'زبون رجّع بضاعة')}
    ${hub('#/debts', 'wallet', 'الديون والتحصيل', 'من عليه، منذ متى، ومواعيد الدفع')}
    ${hub(`#/report/soldby?${ym}`, 'chart', 'المبيعات حسب المادة', 'قديش انباع من كل مادة ومجموعة وربحها')}
    ${hub('#/report/custprofit', 'users', 'أرباح الزبائن', 'من الأكثر ربحاً ومن يسحب كثيراً بربح قليل')}
    ${hub('#/report/dayprofit', 'coins', 'الأرباح اليومية', 'ربح كل يوم بدقة بعد الكلفة والمصاريف')}
    ${ob ? hub('#/outbox', 'chat', `رسائل المندوبين (${ob})`, 'رسائل بانتظار الإرسال للزبائن', 'navy') : ''}
  </div>
  <div class="card"><div class="card-h"><h3>${ico('receipt')} آخر فواتير المبيع</h3><a class="mini" href="#/invoices?t=sale">الكل ←</a></div>
    ${hubInv(lastInv(i => i.type === 'sale'), 'لا توجد فواتير مبيع بعد — ابدأ بأول فاتورة من «فاتورة مبيع».')}</div>`;
  onAct(view, { open: id => go('#/invoice/' + id) });
};

/* ------------------------- المشتريات ------------------------- */
V.purchases = (id, q, view) => {
  const D = dashData(), R = rollAll(), sup = natural(acc('suppliers'), R.suppliers);
  const pr = invSum('purchaseReturn', D.mo), nNeg = negItems().length, nAuto = db.items.filter(it => buyAuto(it)).length;
  view.innerHTML = hubHead(`${ico('truck', 'lg')} المشتريات`, 'شراء البضاعة من الموردين ودفع مستحقاتهم', `<a class="btn pri big" href="#/invoice/new?type=purchase">${ico('plus')} فاتورة شراء</a>`) + `
  <div class="dk-grid">
    ${dk({ l: 'المشتريات — هذا الشهر', i: 'truck', c: 'b', href: '#/invoices?t=purchase', v: hubMoney(D.buy), s: `${D.n.buyN} فاتورة شراء` })}
    ${dk({ l: 'المستحق للموردين (علينا)', i: 'store', c: 'r', href: '#/parties?t=s', v: hubMoney(sup), s: `${suppliers().filter(a => partyBal(a) > 0.004).length} مورد` })}
    ${dk({ l: 'مرتجع الشراء — الشهر', i: 'return', c: 'a', href: '#/invoices?t=purchaseReturn', v: hubMoney(r2(pr.v)), s: `${pr.n} مرتجع` })}
    ${dk({ l: 'مواد بالسالب', i: 'alert', c: nNeg ? 'r' : 'g', href: nNeg ? '#/invoice/new?type=purchase&neg=1' : '#/report/stock', v: `${nNeg} <small>مادة</small>`, s: nNeg ? 'بيعت دون شراء — سجّل شراءها' : 'لا يوجد ✓' })}
  </div>
  <div class="hub-grid">
    ${hub('#/invoice/new?type=purchase', 'truck', 'فاتورة شراء جديدة', 'إدخال بضاعة من مورد (نقدي أو آجل)', 'main')}
    ${hub('#/vouchers?new=payment', 'out', 'سند دفع لمورد', 'دفع مبلغ لمورد أو مصروف')}
    ${hub('#/invoices?t=purchase', 'receipt', 'فواتير الشراء', 'كل فواتير الشراء مع المجاميع')}
    ${hub('#/invoice/new?type=purchaseReturn', 'return', 'مرتجع شراء', 'إرجاع بضاعة للمورد')}
    ${hub('#/parties?t=s', 'store', 'الموردون', 'أرصدة الموردين وكشوف حساباتهم')}
    ${nNeg ? hub('#/invoice/new?type=purchase&neg=1', 'alert', `شراء المواد السالبة (${nNeg})`, 'فاتورة شراء جاهزة بالكميات الناقصة', 'navy') : ''}
    ${hub('#/report/autobuy', 'tag', `أسعار شراء تحتاج تصحيح${nAuto ? ` (${nAuto})` : ''}`, 'ليكون حساب الربح دقيقاً')}
  </div>
  <div class="card"><div class="card-h"><h3>${ico('receipt')} آخر فواتير الشراء</h3><a class="mini" href="#/invoices?t=purchase">الكل ←</a></div>
    ${hubInv(lastInv(i => i.type === 'purchase'), 'لا توجد فواتير شراء بعد.')}</div>`;
  onAct(view, { open: id => go('#/invoice/' + id) });
};

/* ------------------------- المرتجعات ------------------------- */
V.returns = (id, q, view) => {
  const mo = today().slice(0, 7) + '-01', sr = invSum('saleReturn', mo), pr = invSum('purchaseReturn', mo);
  const all = { s: invSum('saleReturn', ''), p: invSum('purchaseReturn', '') };
  view.innerHTML = hubHead(`${ico('return', 'lg')} المرتجعات`, 'إرجاع البضاعة من الزبائن وإلى الموردين — المخزون والحسابات بتتعدّل لحالها') + `
  <div class="dk-grid">
    ${dk({ l: 'مرتجع المبيع — هذا الشهر', i: 'return', c: 'a', href: '#/invoices?t=saleReturn', v: hubMoney(r2(sr.v)), s: `${sr.n} مرتجع` })}
    ${dk({ l: 'مرتجع الشراء — هذا الشهر', i: 'return', c: 'b', href: '#/invoices?t=purchaseReturn', v: hubMoney(r2(pr.v)), s: `${pr.n} مرتجع` })}
    ${dk({ l: 'كل مرتجعات المبيع', i: 'layers', c: 'p', href: '#/invoices?t=saleReturn', v: `${all.s.n} <small>مرتجع</small>`, s: `بقيمة ${fmt0(all.s.v)}` })}
    ${dk({ l: 'كل مرتجعات الشراء', i: 'layers', c: 'p', href: '#/invoices?t=purchaseReturn', v: `${all.p.n} <small>مرتجع</small>`, s: `بقيمة ${fmt0(all.p.v)}` })}
  </div>
  <div class="hub-grid">
    ${hub('#/invoice/new?type=saleReturn', 'return', 'مرتجع مبيع جديد', 'زبون رجّع بضاعة — بترجع للمخزون', 'main')}
    ${hub('#/invoice/new?type=purchaseReturn', 'return', 'مرتجع شراء جديد', 'رجّعت بضاعة للمورد', 'navy')}
    ${hub('#/invoices?t=saleReturn', 'receipt', 'سجل مرتجعات المبيع', 'كل مرتجعات الزبائن')}
    ${hub('#/invoices?t=purchaseReturn', 'receipt', 'سجل مرتجعات الشراء', 'كل المرتجعات للموردين')}
  </div>
  <div class="card"><div class="card-h"><h3>${ico('return')} آخر المرتجعات</h3></div>
    ${hubInv(lastInv(i => i.type === 'saleReturn' || i.type === 'purchaseReturn', 10), 'لا توجد مرتجعات.')}</div>`;
  onAct(view, { open: id => go('#/invoice/' + id) });
};

/* ------------------------- إدارة المخزون ------------------------- */
const MV_KIND = { sale: 'مبيع', purchase: 'شراء', saleReturn: 'مرتجع مبيع', purchaseReturn: 'مرتجع شراء', loss: 'عجز', transfer: 'نقل', open: 'أول المدة' };
V.stock = (id, q, view) => {
  const D = dashData(), E = engine(), st = E.stock, R = rollAll();
  const vis = db.items.filter(i => !i.hidden), IT = new Map(db.items.map(i => [i.id, i]));
  const low = db.items.filter(i => num(i.minQty) > 0 && (st[i.id]?.qty || 0) <= num(i.minQty));
  const nNeg = negItems().length, inStock = vis.filter(i => (st[i.id]?.qty || 0) > 1e-9).length;
  const recent = E.moves.filter(m => m.kind !== 'open' && m.date <= today()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const cars = !!(carNames().length || repNames().length);
  view.innerHTML = hubHead(`${ico('boxes', 'lg')} إدارة المخزون`, 'الكميات وقيمتها، النواقص، وحركة كل مادة', `<a class="btn pri" href="#/report/stock">${ico('layers')} جرد المستودع</a>`) + `
  <div class="dk-grid">
    ${dk({ l: 'قيمة المخزون (بالكلفة)', i: 'coins', c: 'p', href: '#/report/stock', v: hubMoney(natural(acc('inventory'), R.inventory)), s: `${inStock} صنف متوفر من ${vis.length}` })}
    ${dk({ l: 'وارد هذا الشهر', i: 'in', c: 'g', href: '#/invoices?t=purchase', v: `${fmt(D.inQ)} <small>قطعة</small>`, s: `بقيمة ${fmt0(D.inV)}` })}
    ${dk({ l: 'صادر هذا الشهر', i: 'out', c: 'b', href: `#/report/soldby?from=${D.mo}&to=${today()}`, v: `${fmt(D.outQ)} <small>قطعة</small>`, s: `بالكلفة ${fmt0(D.outV)}` })}
    ${dk({ l: 'نواقص', i: 'alert', c: low.length || nNeg ? 'r' : 'g', href: '#/report/stock', v: `${low.length} <small>مادة</small>`, s: `تحت الحد الأدنى${nNeg ? ` · ${nNeg} بالسالب` : ''}` })}
  </div>
  <div class="hub-grid">
    ${hub('#/report/stock', 'layers', 'جرد المستودع', 'الكميات الحالية وقيمتها بالكلفة وبسعر المبيع', 'main')}
    ${hub('#/report/itemcard', 'book', 'بطاقة مادة', 'كل حركات مادة دخولاً وخروجاً')}
    ${hub('#/items', 'barcode', 'الأصناف والباركود', 'إضافة وتعديل المواد والأسعار والباركود')}
    ${hub('#/groups', 'tree', 'مجموعات المواد', 'ترتيب المواد بمجموعات')}
    ${hub('#/invoice/new?type=purchase', 'truck', 'إدخال بضاعة (شراء)', 'فاتورة شراء تزيد المخزون')}
    ${nNeg ? hub('#/invoice/new?type=purchase&neg=1', 'alert', `شراء المواد السالبة (${nNeg})`, 'بيعت أكثر من الموجود', 'navy') : ''}
    ${cars ? hub('#/car', 'car', 'سيارات المندوبين', 'البضاعة مع كل مندوب والنقل والجرد') : ''}
  </div>
  <div class="cols2 hub-cols">
    <div class="card"><div class="card-h"><h3>${ico('alert')} مواد وصلت للحد الأدنى</h3></div>
      ${table(['المادة', 'الكمية', 'الحد الأدنى'], low.map(i => `<tr><td><a href="#/report/itemcard?item=${encodeURIComponent(i.id)}">${esc(i.name)}</a></td><td class="n"><span class="badge low" dir="ltr">${fmt(st[i.id]?.qty || 0)}</span></td><td class="n">${fmt(i.minQty)}</td></tr>`).join(''))}</div>
    <div class="card"><div class="card-h"><h3>${ico('clock')} آخر حركات المستودع</h3></div>
      ${table(['التاريخ', 'المادة', 'الحركة', 'وارد', 'صادر'], recent.map(m => `<tr><td class="n">${esc(m.date)}</td><td><a href="#/report/itemcard?item=${encodeURIComponent(m.item)}">${esc((IT.get(m.item) || {}).name || '؟')}</a></td><td><span class="badge ${typeCls(m.kind) || ''}">${MV_KIND[m.kind] || ''}</span></td><td class="n pos">${m.in ? fmt(m.in) : m.moved ? fmt(m.moved) : ''}</td><td class="n">${m.out ? fmt(m.out) : ''}</td></tr>`).join(''), '', 'mv-tbl')}</div>
  </div>`;
};

/* ------------------------- الصندوق والحسابات ------------------------- */
V.cash = (id, q, view) => {
  const D = dashData(), R = rollAll(), t = today();
  const boxes = cashAccounts().map(a => ({ a, b: natural(a, R[a.id]) }));
  const vt = db.vouchers.filter(v => v.date === t);
  const rc = vt.filter(v => v.type === 'receipt'), py = vt.filter(v => v.type !== 'receipt');
  const vs = l => r2(l.reduce((s, v) => s + num(v.amount) * docRate(v), 0));
  const lastV = db.vouchers.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, 8);
  view.innerHTML = hubHead(`${ico('wallet', 'lg')} الصندوق والحسابات`, 'النقدية، سندات القبض والدفع، القيود ودليل الحسابات') + `
  <div class="dk-grid">
    ${dk({ l: 'رصيد النقدية (صندوق + بنك)', i: 'wallet', c: 'p', v: hubMoney(natural(acc('cashGroup'), R.cashGroup)), s: `${boxes.length} حساب نقدي` })}
    ${dk({ l: 'داخل اليوم', i: 'in', c: 'g', v: hubMoney(D.cashIn), s: `${rc.length} سند قبض بقيمة ${fmt(vs(rc))}` })}
    ${dk({ l: 'خارج اليوم', i: 'out', c: 'r', v: hubMoney(D.cashOut), s: `${py.length} سند دفع بقيمة ${fmt(vs(py))}` })}
    ${dk({ l: 'صافي حركة اليوم', i: 'trend', c: D.cashIn - D.cashOut < 0 ? 'r' : 'g', v: `<span class="${D.cashIn - D.cashOut < 0 ? 'neg' : ''}" dir="ltr">${fmt0(D.cashIn - D.cashOut)}</span>`, s: 'المقبوض ناقص المدفوع' })}
  </div>
  <div class="hub-grid">
    ${hub('#/voucher/new?type=receipt', 'in', 'سند قبض', 'استلام مبلغ (من زبون أو غيره)', 'main')}
    ${hub('#/vouchers?new=payment', 'out', 'سند دفع', 'دفع مبلغ لمورد أو مصروف', 'navy')}
    ${hub('#/vouchers', 'receipt', 'السندات', 'كل سندات القبض والدفع')}
    ${hub('#/journal', 'book', 'القيود اليومية', 'كل القيود مع قيد يدوي جديد')}
    ${hub('#/accounts', 'tree', 'دليل الحسابات', 'الحسابات وأرصدتها وإضافة حساب')}
    ${hub('#/report/statement', 'layers', 'كشف حساب', 'حركة أي حساب مع الرصيد التراكمي')}
    ${hub('#/report/trial', 'calc', 'ميزان المراجعة', 'مجاميع وأرصدة كل الحسابات')}
    ${hub('#/report/balance', 'pie', 'الميزانية العمومية', 'الأصول والخصوم وحقوق الملكية')}
  </div>
  <div class="cols2 hub-cols">
    <div class="card"><div class="card-h"><h3>${ico('cash')} الصناديق والبنوك</h3></div>
      ${table(['الحساب', 'الرصيد', ''], boxes.map(x => `<tr><td>${esc(x.a.name)}</td><td class="n ${x.b < 0 ? 'neg' : ''}"><span dir="ltr">${fmt(x.b)}</span> <small class="muted">${esc(cur())}</small></td><td class="ac"><a class="mini" href="#/report/statement?acc=${encodeURIComponent(x.a.id)}">كشف</a></td></tr>`).join(''))}</div>
    <div class="card"><div class="card-h"><h3>${ico('clock')} آخر السندات</h3><a class="mini" href="#/vouchers">الكل ←</a></div>
      ${table(['الرقم', 'النوع', 'التاريخ', 'الحساب', 'المبلغ'], lastV.map(v => `<tr data-act="vopen" data-id="${esc(v.id)}"><td class="n">${esc(v.no)}<br><small>${esc(documentSeries(v))}</small></td><td><span class="badge ${v.type === 'receipt' ? 'sale' : 'purchase'}">${v.type === 'receipt' ? 'قبض' : 'دفع'}</span></td><td class="n">${esc(v.date)}</td><td>${esc(accName(v.acc))}</td><td class="n">${fmt(v.amount)} <small class="muted">${esc(docSym(v))}</small></td></tr>`).join(''), '', 'inv-mini')}</div>
  </div>`;
  onAct(view, { vopen: id => go('#/voucher/' + id) });
};
