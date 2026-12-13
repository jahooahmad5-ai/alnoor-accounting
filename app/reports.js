'use strict';
// دفتر — التقارير
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- التقارير ------------------------- */
// A provisional cost is never a certified actual cost. Keep historical values unchanged;
// disclose the estimated component rather than silently restating past accounts.
function profitEstimateNote(from, to, accept = () => true) {
  const ms = engine().moves.filter(m => (m.kind === 'sale' || m.kind === 'saleReturn') && m.est
    && (!from || m.date >= from) && (!to || m.date <= to) && accept(m));
  if (!ms.length) return '';
  const n = new Set(ms.map(m => m.item)).size;
  const amount = ms.reduce((a,m) => a + Math.abs(num(m.est) * num(m.estPrice)), 0);
  return '<p class="pw-warn profit-estimate-note">⚠️ الربح المعروض تقديري جزئياً: توجد تكلفة غير مؤكدة لـ ' + n
    + ' مادة، وقيمة الكلفة المحسوبة تقديرياً ' + fmt(amount) + ' ' + esc(cur())
    + '. الأرقام المحاسبية لم تُغيّر؛ لا تعتمد الربح كنهائي حتى تتحقق من التكلفة الفعلية.</p>';
}
// أرباح كل زبون بفترة: من حركات المستودع (المبيع ناقص المرتجع) — الكلفة بالمتوسط المرجّح وقت البيع
function custProfit(from, to) {
  const agg = {}, debts = sums();
  for (const m of engine().moves) {
    if ((m.kind !== 'sale' && m.kind !== 'saleReturn') || m.date < from || m.date > to) continue;
    const a = acc(m.party), id = a && !isWalkin(a.id) ? a.id : '_cash';
    const c = agg[id] || (agg[id] = { id, acc: id !== '_cash', name: id !== '_cash' ? a.name : 'زبائن نقديون', val: 0, cost: 0, qty: 0, refs: new Set() });
    const sg = m.kind === 'sale' ? 1 : -1;
    c.val += sg * m.val; c.cost += sg * m.cost; c.qty += sg * (m.out || m.in);
    if (m.kind === 'sale') c.refs.add(m.ref);
  }
  return Object.values(agg).map(c => {
    const val = r2(c.val), cost = r2(c.cost), profit = r2(val - cost);
    const d = debts[c.id];
    return { id: c.id, acc: c.acc, name: c.name, val, cost, profit, qty: r2(c.qty), n: c.refs.size, margin: val > 0 ? profit / val : 0, debt: d ? d.dr - d.cr : 0 };
  });
}
/* الأرباح اليومية — من القيود نفسها، فبتطابق قائمة الدخل بالقرش:
   المبيعات (ناقص المرتجع والحسم) − كلفة البضاعة = مجمل الربح، وبعدين ناقص المصاريف وزايد الإيرادات التانية = صافي الربح.
   القطع يلي انباعت أكتر من الموجود (نسيت فاتورة شراء) كلفتها من سعر الشراء بالبطاقة (شوف engine). */
function dayProfit(from, to = from) {
  const E = engine(), days = {}, rows = [], exp = {};
  const D = d => days[d] || (days[d] = { sales: 0, cogs: 0, other: 0, exp: 0 });
  const T = { sale: 0, ret: 0, nSale: 0, sales: 0, cogs: 0, adj: 0, other: 0, exp: 0 };
  const IV = new Map(db.invoices.map(i => [i.id, i]));
  for (const e of E.entries) {
    if (e.date < from) continue;
    if (e.date > to) break;
    let sl = 0, cg = 0, ot = 0, ex = 0;
    for (const l of e.lines) {
      const v = num(l.dr) - num(l.cr);
      if (isUnder(l.acc, 'sales')) sl -= v;
      else if (isUnder(l.acc, 'revenue')) ot -= v;
      else if (isUnder(l.acc, 'cogs')) cg += v;
      else if (isUnder(l.acc, 'expenses')) { ex += v; exp[l.acc] = (exp[l.acc] || 0) + v; }
    }
    if (!sl && !cg && !ot && !ex) continue;
    const d = D(e.date); d.sales += sl; d.cogs += cg; d.other += ot; d.exp += ex;
    T.sales += sl; T.cogs += cg; T.other += ot; T.exp += ex;
    const inv = e.src === 'invoice' ? IV.get(e.ref) : null;
    if (inv && (inv.type === 'sale' || inv.type === 'saleReturn')) {
      if (inv.type === 'sale') { T.sale += sl; T.nSale++; } else T.ret -= sl;
      rows.push({ inv, sales: r2(sl), cost: r2(cg), profit: r2(sl - cg) });
    } else if (sl || cg) { T.adj += cg; if (sl) T.sale += sl; rows.push({ desc: e.desc, sales: r2(sl), cost: r2(cg), profit: r2(sl - cg) }); }
  }
  // القطع يلي ما كان إلها شراء
  const est = {};
  for (const m of E.moves) {
    if (!m.est || m.kind !== 'sale' || m.date < from || m.date > to) continue;
    const x = est[m.item] || (est[m.item] = { qty: 0, cost: 0, price: m.estPrice });
    x.qty += m.est; x.cost += m.est * m.estPrice; x.price = m.estPrice;
  }
  const R = o => { for (const k in o) if (typeof o[k] === 'number') o[k] = r2(o[k]); return o; };
  R(T); Object.values(days).forEach(R);
  T.gross = r2(T.sales - T.cogs); T.net = r2(T.gross + T.other - T.exp);
  return {
    T, days, rows, exp: Object.entries(exp).map(([id, v]) => ({ id, name: accName(id), amt: r2(v) })).filter(x => x.amt),
    est: Object.entries(est).map(([id, x]) => { const it = db.items.find(i => i.id === id) || { name: '؟' }; return { id, it, qty: r2(x.qty), price: r2(x.price), cost: r2(x.cost), auto: buyAuto(it) }; }),
  };
}
const REPORTS = {
  dayprofit: { t: 'الأرباح اليومية', d: 'ربح كل يوم بدقة: المبيعات مطروحاً منها الكلفة والمصاريف — والمواد التي بيعت دون شراء تُحسب بسعر شرائها' },
  statement: { t: 'كشف حساب', d: 'حركة أي حساب أو عميل أو مورد مع الرصيد التراكمي' },
  trial: { t: 'ميزان المراجعة', d: 'مجاميع وأرصدة كل الحسابات خلال فترة' },
  income: { t: 'قائمة الدخل (الأرباح والخسائر)', d: 'الإيرادات والمصاريف وصافي الربح' },
  balance: { t: 'الميزانية العمومية', d: 'الأصول والخصوم وحقوق الملكية بتاريخ معيّن' },
  stock: { t: 'جرد المستودع', d: 'الكميات الحالية وقيمتها بالكلفة وبسعر المبيع' },
  itemcard: { t: 'بطاقة مادة', d: 'كل حركات مادة معيّنة دخولاً وخروجاً' },
  autobuy: { t: 'مواد سعر شرائها غير حقيقي', d: 'المواد التي عُبّئ سعر شرائها تلقائياً (المبيع − 20٪) أو ليس لها سعر شراء — صحّحها من هنا ليكون الربح صحيحاً' },
  soldby: { t: 'المبيعات حسب المادة والمجموعة', d: 'مبيعات كل مجموعة وكل مادة (عدد القطع والمبلغ والربح) في أي فترة — للجميع أو لمندوب محدد' },
  custprofit: { t: 'أرباح الزبائن', d: 'من الأكثر ربحاً ومن الأكثر سحباً للبضاعة — ومن يسحب كثيراً بربح قليل' },
  parties: { t: 'أرصدة العملاء والموردين', d: 'من له ومن عليه بتاريخ معيّن' },
};
V.reports = (id, q, view) => {
  view.innerHTML = head('التقارير') + `<div class="rep-grid">${Object.entries(REPORTS).map(([k, r]) => `<a href="#/report/${k}"><b>${r.t}</b><span>${r.d}</span></a>`).join('')}</div>`;
};
V.report = (type, q, view) => {
  // تقارير انشالت لأنها مكررة: «مبيعات المواد باليوم» و«أرباح المواد» صاروا بـ«قديش انباع»
  if (type === 'daysales' || type === 'itemprofit') {
    const qs = new URLSearchParams(); if (q.day) { qs.set('from', q.day); qs.set('to', q.day); } else { if (q.from) qs.set('from', q.from); if (q.to) qs.set('to', q.to); } if (q.rep) qs.set('rep', q.rep);
    return go('#/report/soldby' + (qs.toString() ? '?' + qs : ''));
  }
  const R = REPORTS[type]; if (!R) return go('#/reports');
  // التواريخ جاية من الرابط: بس شكل تاريخ صحيح (أي شي تاني منتجاهله — حماية من الروابط الملغومة)
  const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const from = okDate(q.from) ? q.from : db.settings.startDate, to = okDate(q.to) ? q.to : today();
  const F = { from: { k: 'from', l: 'من تاريخ', t: 'date' }, to: { k: 'to', l: 'إلى تاريخ', t: 'date' } };
  let filters = [], body = '', waMsg = null, waAcc = null;
  const vals = { ...q, from, to };

  if (type === 'statement') {
    filters = [{ k: 'acc', l: 'الحساب', t: 'select', opts: [['', '— اختر —'], ...treeOrder().map(({ a, d }) => [a.id, ' '.repeat(d * 3) + a.code + ' - ' + a.name])] }, F.from, F.to];
    const a = acc(q.acc);
    if (!a) body = '<p class="muted">اختر حساباً لعرض كشفه.</p>';
    else {
      const ids = new Set(descendants(a.id)), sign = DEBIT_NATURE.includes(a.type) ? 1 : -1;
      let open = 0, bal, tdr = 0, tcr = 0; const rows = [];
      for (const e of engine().entries) {
        if (e.date > to) break;
        for (const l of e.lines) {
          if (!ids.has(l.acc)) continue;
          const net = (l.dr - l.cr) * sign;
          if (e.date < from) { open += net; continue; }
          rows.push({ e, l, net });
        }
      }
      bal = open;
      const html = rows.map(({ e, l, net }) => {
        bal += net; tdr += l.dr; tcr += l.cr;
        return `<tr><td class="n">${esc(e.date)}</td><td>${SRC[e.src]} ${esc(e.no)}</td><td>${esc(e.desc)}${l.note ? ' — ' + esc(l.note) : ''}${ids.size > 1 ? ` <small class="muted">[${esc(accName(l.acc))}]</small>` : ''}</td>
          <td class="n">${l.dr ? fmt(l.dr) : ''}</td><td class="n">${l.cr ? fmt(l.cr) : ''}</td><td class="n">${fmt(Math.abs(bal))} <small class="muted">${bal ? balLabel(a, bal) : ''}</small></td></tr>`;
      }).join('');
      body = `<h3>${esc(a.code + ' - ' + a.name)} <small class="muted">من ${esc(from)} إلى ${esc(to)}</small></h3>` +
        table(['التاريخ', 'المستند', 'البيان', 'مدين', 'دائن', 'الرصيد'],
          `<tr class="grp"><td colspan="5">رصيد سابق</td><td class="n">${fmt(Math.abs(open))} <small class="muted">${open ? balLabel(a, open) : ''}</small></td></tr>` + html,
          `<tr><td colspan="3">المجموع / الرصيد النهائي</td><td class="n">${fmt(tdr)}</td><td class="n">${fmt(tcr)}</td><td class="n">${fmt(Math.abs(bal))} ${bal ? balLabel(a, bal) : ''}</td></tr>`);
      if ([...customers(), ...suppliers()].includes(a)) { waAcc = a; waMsg = waStatementText(a, from, to, rows, open, bal); }
      if (FX().rate && r2(bal)) body += `<p class="muted">الرصيد النهائي بالدولار حسب سعر الصرف الحالي (${fmt(FX().rate)}): <b>${fmt(Math.abs(bal) / FX().rate)} ${esc(FX().sym)}</b> ${balLabel(a, bal)}</p>`;
    }
  }

  if (type === 'trial') {
    filters = [F.from, F.to];
    const RU = rollup(sums(from, to));
    let T = { dr: 0, cr: 0, bd: 0, bc: 0 };
    const rows = treeOrder().filter(({ a }) => RU[a.id].dr || RU[a.id].cr).map(({ a, d }) => {
      const s = RU[a.id], b = r2(s.dr - s.cr), g = isGroup(a);
      if (!g) { T.dr += s.dr; T.cr += s.cr; if (b > 0) T.bd += b; else T.bc -= b; }
      return `<tr class="${g ? 'grp' : ''}"><td class="n">${esc(a.code)}</td><td style="padding-inline-start:${10 + d * 16}px">${esc(a.name)}</td><td class="n">${fmt(s.dr)}</td><td class="n">${fmt(s.cr)}</td><td class="n">${b > 0 ? fmt(b) : ''}</td><td class="n">${b < 0 ? fmt(-b) : ''}</td></tr>`;
    }).join('');
    const okk = r2(T.dr) === r2(T.cr);
    body = table(['الرمز', 'الحساب', 'مجموع مدين', 'مجموع دائن', 'رصيد مدين', 'رصيد دائن'], rows,
      `<tr><td colspan="2">الإجمالي</td><td class="n">${fmt(T.dr)}</td><td class="n">${fmt(T.cr)}</td><td class="n">${fmt(T.bd)}</td><td class="n">${fmt(T.bc)}</td></tr>`) +
      `<p class="${okk ? 'ok' : 'bad'}">${okk ? 'الميزان متوازن ✓' : 'الميزان غير متوازن!'}</p>`;
  }

  // oc: عمود تالت بالعملة القديمة (قائمة الدخل إذا «العملة القديمة» شغّالة)
  const section = (rootId, RU, title, oc) => {
    const o = v => (oc ? `<td class="n muted">${oldAmt(v)}</td>` : '');
    const rows = treeOrder().filter(({ a }) => isUnder(a.id, rootId) && a.id !== rootId && r2(natural(a, RU[a.id]))).map(({ a, d }) =>
      `<tr class="${isGroup(a) ? 'grp' : ''}"><td style="padding-inline-start:${10 + (d - 1) * 16}px">${esc(a.name)}</td><td class="n">${fmt(natural(a, RU[a.id]))}</td>${o(natural(a, RU[a.id]))}</tr>`).join('');
    const tot = natural(acc(rootId), RU[rootId]);
    return { html: `<tr class="sec-title"><td colspan="${oc ? 3 : 2}">${title}</td></tr>${rows}<tr class="grp"><td>إجمالي ${title}</td><td class="n">${fmt(tot)}</td>${o(tot)}</tr>`, tot };
  };

  if (type === 'income') {
    filters = [F.from, F.to];
    const RU = rollup(sums(from, to));
    const oc = oldOn(), rv = section('revenue', RU, 'الإيرادات', oc), ex = section('expenses', RU, 'المصاريف', oc), net = rv.tot - ex.tot;
    // تنبيه: شو ممكن يكبّر الربح على الفاضي
    const nAuto = db.items.filter(it => buyAuto(it)).length, nNeg = negItems().length;
    const warn = (nAuto ? `<a class="pw-warn" href="#/report/autobuy?from=${esc(from)}&to=${esc(to)}">⚠️ ${nAuto} مادة سعر شرائها غير حقيقي (عُبّئ تلقائياً أو ناقص) — قد يكون الربح أكبر من الحقيقي ← <u>صحّحها</u></a>` : '')
      + (nNeg ? `<a class="pw-warn" href="#/items">⚠️ ${nNeg} مادة كميتها بالسالب (بيعت دون شراء، وكلفتها ناقصة) ← <u>🛒 شراء المواد السالبة</u></a>` : '');
    body = profitEstimateNote(from, to) + warn + table(['البند', 'المبلغ', ...(oc ? ['بالقديم'] : [])], rv.html + ex.html, `<tr><td>${net >= 0 ? 'صافي الربح' : 'صافي الخسارة'}</td><td class="n ${net < 0 ? 'neg' : 'pos'}">${fmt(Math.abs(net))}</td>${oc ? `<td class="n ${net < 0 ? 'neg' : 'pos'}">${oldAmt(Math.abs(net))}</td>` : ''}</tr>`);
  }

  if (type === 'balance') {
    filters = [F.to];
    const RU = rollup(sums(null, to));
    const as = section('assets', RU, 'الأصول'), li = section('liabilities', RU, 'الخصوم'), eq = section('equity', RU, 'حقوق الملكية');
    const profit = natural(acc('revenue'), RU.revenue) - natural(acc('expenses'), RU.expenses);
    const right = li.tot + eq.tot + profit, okk = r2(as.tot) === r2(right);
    body = `<div class="cols2"><div>${table(['البند', 'المبلغ'], as.html)}</div><div>${table(['البند', 'المبلغ'], li.html + eq.html +
      `<tr><td>صافي ربح/خسارة الفترة</td><td class="n ${profit < 0 ? 'neg' : ''}">${fmt(profit)}</td></tr>`, `<tr><td>إجمالي الخصوم وحقوق الملكية</td><td class="n">${fmt(right)}</td></tr>`)}</div></div>
      <p class="${okk ? 'ok' : 'bad'}">${okk ? 'الميزانية متوازنة ✓' : 'الميزانية غير متوازنة!'}</p>`;
  }

  if (type === 'stock') {
    filters = [{ k: 'g', l: 'المجموعة', t: 'select', opts: [['', 'كل المجموعات'], ...grpOpts().slice(1)] }];
    const st = engine().stock, valuation=inventoryBookReview(); let tc = 0, ts = 0;
    const gids = q.g ? new Set(grpDesc(q.g)) : null;
    // إذا في سيارات مندوبين: عمود للمحل وعمود لكل سيارة (الكمية = مجموعهن)
    const locs = [...new Set(Object.values(st).flatMap(s => Object.keys(s.loc || {}).filter(k => k !== SHOP && Math.abs(s.loc[k]) > 1e-9)).concat(activeCars().map(carKey)))];
    const locCols = locs.length ? [SHOP, ...locs] : [];
    const rows = [...db.items].sort(byCode).filter(i => !gids || gids.has(i.group)).map(i => {
      const s = st[i.id] || { qty: 0, avg: 0, loc: {} }, c = valuation.byItem[i.id]||0, sv = s.qty * num(i.sellPrice); tc += c; ts += sv;
      return `<tr><td class="n">${esc(i.code)}</td><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td>${locCols.map(k => `<td class="n">${fmt((s.loc || {})[k] || 0)}</td>`).join('')}<td class="n">${fmt(s.qty)}</td><td class="n">${fmt(s.avg)}</td><td class="n">${fmt(c)}</td><td class="n">${fmt(i.sellPrice)}</td><td class="n">${fmt(sv)}</td></tr>`;
    }).join('');
    const shortages=stockShortages(st,db.items.filter(i=>!gids||gids.has(i.group)));
    const warning=shortages.length?`<div class="card" style="border:2px solid #b45309"><h3>⚠️ عجز المخزون — ${shortages.length} مادة</h3><p>هذه الكميات محسوبة من العمليات المحفوظة. راجع الجرد والفواتير والنقل قبل أي تسوية؛ لا تُنشأ مشتريات أو قيود تلقائياً.</p>${table(['المادة','إجمالي الكمية','المواقع السالبة'],shortages.map(x=>`<tr><td><a href="#/report/itemcard?item=${encodeURIComponent(x.id)}">${esc(x.name)}</a></td><td class="n">${fmt(x.total)}</td><td>${x.locations.map(l=>esc(locName(l.location))+' : '+fmt(l.qty)).join('، ')||'—'}</td></tr>`).join(''))}</div>`:'';
    const valuationNote='<p class="muted">القيمة الدفترية محسوبة من تكاليف حركات المواد؛ متوسط الكلفة التشغيلي قد يختلف عن قيمة الرصيد عند العجز أو التسويات.</p>';
    const valuationWarnings=valuation.differences.filter(x=>!gids||gids.has(db.items.find(i=>i.id===x.id)?.group));
    const discrepancy=valuationWarnings.length||valuation.unallocated||valuation.problems.length
      ? '<div class="card"><h3>⚠️ فروقات تقييم تحتاج مراجعة</h3>'+valuationWarnings.map(x=>'<p>'+esc(db.items.find(i=>i.id===x.id)?.name||x.id)+' — دفتري: '+fmt(x.value)+'؛ كمية × متوسط: '+fmt(x.averageValue)+'؛ فرق: '+fmt(x.difference)+'</p>').join('')
        +(valuation.unallocated?'<p>فرق غير موزع بين مجموع حركات المواد وحساب المخزون (كل المجموعات): '+fmt(valuation.unallocated)+'</p>':'')
        +valuation.problems.map(x=>'<p>'+esc(x)+'</p>').join('')+'</div>':'';
    body = warning + valuationNote + discrepancy + table(['الرمز', 'المادة', 'الوحدة', ...locCols.map(k => esc(locName(k))), locCols.length ? 'المجموع' : 'الكمية', 'متوسط الكلفة', 'القيمة الدفترية', 'سعر المبيع', 'القيمة بسعر المبيع'], rows,
      `<tr><td colspan="${5 + locCols.length}">الإجمالي</td><td class="n">${fmt(tc)}</td><td></td><td class="n">${fmt(ts)}</td></tr>`);
  }

  if (type === 'itemcard') {
    filters = [{ k: 'item', l: 'المادة', t: 'select', opts: [['', '— اختر —'], ...[...db.items].sort(byCode).map(i => [i.id, (i.code ? i.code + ' - ' : '') + i.name])] }, F.from, F.to];
    const it = db.items.find(i => i.id === q.item);
    if (!it) body = '<p class="muted">اختر مادة.</p>';
    else {
      let qty = 0, open = 0; const rows = [];
      engine().moves.filter(m => m.item === it.id).forEach(m => {
        if (m.date < from) { open += m.in - m.out; return; }
        if (m.date > to) return;
        rows.push(m);
      });
      qty = open;
      body = `<h3>${esc(it.name)} <small class="muted">${esc(it.unit || '')}</small></h3>` + table(['التاريخ', 'الحركة', 'الطرف', 'وارد', 'صادر', 'السعر', 'الرصيد'],
        (open ? `<tr class="grp"><td colspan="6">رصيد سابق</td><td class="n">${fmt(open)}</td></tr>` : '') +
        rows.map(m => { qty += m.in - m.out; return `<tr${m.ref ? ` data-act="inv" data-id="${esc(m.ref)}"` : ''}><td class="n">${esc(m.date)}</td><td>${esc(m.label)}</td><td>${esc(accName(m.party))}</td><td class="n">${m.in ? fmt(m.in) : ''}</td><td class="n">${m.out ? fmt(m.out) : ''}</td><td class="n">${fmt(m.price)}</td><td class="n">${fmt(qty)}</td></tr>`; }).join(''));
    }
  }

  if (type === 'autobuy') {
    filters = [F.from, F.to];
    const agg = {};
    engine().moves.filter(m => (m.kind === 'sale' || m.kind === 'saleReturn') && m.date >= from && m.date <= to).forEach(m => {
      const a = agg[m.item] || (agg[m.item] = { qty: 0, val: 0, cost: 0 }), sg = m.kind === 'sale' ? 1 : -1;
      a.qty += sg * (m.out || m.in); a.val += sg * m.val; a.cost += sg * m.cost;
    });
    const list = db.items.filter(it => buyAuto(it)).map(it => ({ it, k: buyAuto(it), a: agg[it.id] || { qty: 0, val: 0, cost: 0 } }))
      .sort((x, y) => (y.a.val - y.a.cost) - (x.a.val - x.a.cost) || byCode(x.it, y.it));
    let T = { val: 0, cost: 0 };
    const rows = list.map(({ it, k, a }) => {
      const p = a.val - a.cost; T.val += a.val; T.cost += a.cost;
      return `<tr><td><b>${esc(it.name)}</b><br><small class="${k === 'none' ? 'bad' : 'muted'}">${k === 'none' ? '❌ ليس لها سعر شراء' : '🤖 عُبّئ تلقائياً'}</small>${a.qty ? `<br><small class="muted">بيع منها ${fmt(a.qty)} بمبلغ ${fmt(a.val)} — الربح المحسوب <b class="${p < 0 ? 'neg' : 'pos'}">${fmt(p)}</b></small>` : ''}</td>
        <td class="n">${fmt(it.sellPrice)}</td>
        <td class="ab-fix"><input type="number" step="any" inputmode="decimal" data-buy="${esc(it.id)}" value="${num(it.buyPrice) || ''}" placeholder="0"><button class="mini" data-act="fixbuy" data-id="${esc(it.id)}">💾</button></td></tr>`;
    }).join('');
    body = (list.length ? `<p class="muted" style="margin-top:0">${list.length} مادة. اكتب سعر الشراء الحقيقي واضغط 💾 — يُعدَّل في بطاقة المادة وفي فواتير «شراء المواد السالبة»، ويُصحَّح الربح تلقائياً.</p>` : '<p>✅ كل المواد لها سعر شراء حقيقي.</p>') +
      (list.length ? table(['المادة', 'سعر المبيع', 'سعر الشراء الحقيقي'], rows,
        `<tr><td colspan="3">مبيعات هذه المواد في الفترة ${fmt(T.val)} — ربحها المحسوب ${fmt(T.val - T.cost)}</td></tr>`) : '');
  }

  if (type === 'soldby') {
    // الفترة: افتراضياً اليوم
    const f0 = okDate(q.from) ? q.from : today(), t0 = okDate(q.to) ? q.to : today();
    const reps = [...new Set(db.invoices.map(i => i.rep).filter(Boolean))].sort();
    const rf = q.rep === '-' || reps.includes(q.rep) ? q.rep : '';
    const gf = q.g === 'none' || grp(q.g) ? q.g : '';
    const itf = db.items.find(i => i.id === q.item) ? q.item : '';
    filters = [F.from, F.to,
      ...(reps.length ? [{ k: 'rep', l: 'البائع', t: 'select', opts: [['', 'الكل'], ['-', 'من جهازي'], ...reps.map(r => [r, '🧑‍💼 ' + r])] }] : []),
      { k: 'g', l: 'المجموعة', t: 'select', opts: [['', '📂 كل المجموعات'], ...grpOpts().slice(1), ['none', '— مواد بدون مجموعة —']] },
      { k: 'item', l: 'المادة', t: 'select', opts: [['', '📦 كل المواد'], ...[...db.items].sort(byCode).map(i => [i.id, (i.code ? i.code + ' - ' : '') + i.name])] }];
    Object.assign(vals, { from: f0, to: t0, rep: rf, g: gf, item: itf });
    const gIds = gf && gf !== 'none' ? new Set(grpDesc(gf)) : null;
    const inScope = it => (itf ? it.id === itf : gf === 'none' ? !it.group || !grp(it.group) : !gIds || gIds.has(it.group));
    const ivs = new Map(db.invoices.filter(i => i.date >= f0 && i.date <= t0 && (i.type === 'sale' || i.type === 'saleReturn') && (!rf || (rf === '-' ? !i.rep : i.rep === rf))).map(i => [i.id, i]));
    const IT = new Map(db.items.map(i => [i.id, i]));
    // المجموعة يلي بتنعرض: الفرعية المباشرة تحت المجموعة المختارة (أو الرئيسية إذا ما اخترت)
    const top = it => {
      let g = grp(it.group); if (!g) return gf && gf !== 'none' ? gf : 'none';
      const stop = gf && gf !== 'none' ? gf : null;
      while (g && (g.parent || null) !== stop && g.id !== stop) g = grp(g.parent);
      return g ? g.id : 'none';
    };
    const items = {}, groups = {}, lines = [];
    for (const m of engine().moves) {
      if (!ivs.has(m.ref) || (m.kind !== 'sale' && m.kind !== 'saleReturn')) continue;
      const it = IT.get(m.item); if (!it || !inScope(it)) continue;
      const sg = m.kind === 'sale' ? 1 : -1, qn = m.out || m.in;
      const a = items[m.item] || (items[m.item] = { it, sold: 0, ret: 0, val: 0, cost: 0 });
      if (sg > 0) a.sold += qn; else a.ret += qn;
      a.val += sg * m.val; a.cost += sg * m.cost;
      const gk = top(it), G = groups[gk] || (groups[gk] = { id: gk, qty: 0, val: 0, cost: 0, n: new Set() });
      G.qty += sg * qn; G.val += sg * m.val; G.cost += sg * m.cost; G.n.add(m.item);
      if (itf) lines.push({ m, inv: ivs.get(m.ref), sg, qn });
    }
    const L = Object.values(items).map(a => ({ ...a, qty: r2(a.sold - a.ret), val: r2(a.val), profit: r2(a.val - a.cost) })).sort((x, y) => y.qty - x.qty || y.val - x.val);
    const T = L.reduce((t, x) => ({ qty: t.qty + x.qty, val: t.val + x.val, profit: t.profit + x.profit }), { qty: 0, val: 0, profit: 0 });
    const C = esc(cur()), cls = v => (v < 0 ? 'neg' : 'pos');
    const qs = o => '#/report/soldby?' + new URLSearchParams(Object.entries({ from: f0, to: t0, rep: rf, g: gf, item: itf, ...o }).filter(([, v]) => v)).toString();
    const d0 = new Date(today() + 'T12:00'), wk = new Date(d0); wk.setDate(wk.getDate() - ((wk.getDay() + 1) % 7)); // الأسبوع من السبت
    const quick = [['اليوم', today(), today()], ['أمس', daysAgo(1), daysAgo(1)], ['هذا الأسبوع', isoLocal(wk), today()], ['هذا الشهر', today().slice(0, 8) + '01', today()], ['آخر 30 يوم', daysAgo(29), today()]];
    const unit = it => (it.unit ? ` <small class="muted">${esc(it.unit)}</small>` : '');
    const scope = itf ? esc(IT.get(itf).name) : gf === 'none' ? 'مواد بدون مجموعة' : gf ? esc(grp(gf).name) : '';
    body = profitEstimateNote(f0, t0, m => ivs.has(m.ref) && IT.has(m.item) && inScope(IT.get(m.item))) + `<div class="sb-quick">${quick.map(([l, a, b]) => `<a class="btn${f0 === a && t0 === b ? ' pri' : ''}" href="${qs({ from: a, to: b })}">${l}</a>`).join('')}</div>` +
      `<p class="muted sb-scope">من ${esc(f0)} إلى ${esc(t0)}${rf ? ` — ${rf === '-' ? 'من جهازي' : '🧑‍💼 ' + esc(rf)}` : ''}${scope ? ` — <b>${scope}</b> <a href="${qs({ g: '', item: '' })}">✕</a>` : ''}</p>` +
      (!L.length ? '<p class="muted" style="text-align:center;padding:20px">لم يُبع شيء في هذه الفترة.</p>' : `
      <div class="kpis k3">${kpi('عدد القطع', fmt(r2(T.qty)), 'g')}${kpi('المبيعات (' + C + ')', fmt(r2(T.val)), 'p')}${kpi('الربح', `<span class="${cls(T.profit)}">${fmt(r2(T.profit))}</span>`, 'a')}</div>` +
      (!itf && Object.keys(groups).length > 1 || (!itf && !gf) ? `<h3>📂 حسب المجموعة</h3>` + table(['المجموعة', 'القطع', 'المبلغ', 'الربح'],
        Object.values(groups).sort((x, y) => y.qty - x.qty).map(G => `<tr${G.id !== gf ? ` data-act="sbg" data-id="${esc(G.id)}"` : ''}><td><b>${G.id === 'none' ? '— بدون مجموعة —' : esc(grp(G.id).name)}</b> <small class="muted">(${G.n.size} مادة)</small></td><td class="n"><b>${fmt(r2(G.qty))}</b></td><td class="n">${fmt(r2(G.val))}</td><td class="n ${cls(G.val - G.cost)}">${fmt(r2(G.val - G.cost))}</td></tr>`).join(''), '', 'sb-tbl') : '') +
      (itf ? '' : `<h3>📦 حسب المادة</h3>` + table(['المادة', 'القطع', 'المبلغ', 'الربح'], L.map(x => `<tr data-act="sbi" data-id="${esc(x.it.id)}"><td><b>${esc(x.it.name)}</b>${unit(x.it)}</td>
        <td class="n"><b>${fmt(x.qty)}</b>${x.ret ? `<small class="muted ds-ret">مرتجع ${fmt(x.ret)}</small>` : ''}</td><td class="n">${fmt(x.val)}</td><td class="n ${cls(x.profit)}">${fmt(x.profit)}</td></tr>`).join(''),
        `<tr><td>المجموع (${L.length} مادة)</td><td class="n">${fmt(r2(T.qty))}</td><td class="n">${fmt(r2(T.val))}</td><td class="n">${fmt(r2(T.profit))}</td></tr>`, 'sb-tbl')) +
      (itf ? `<h3>🧾 الفواتير</h3>` + table(['التاريخ', 'الفاتورة', 'الزبون', 'الكمية', 'السعر', 'المبلغ'], lines.map(({ m, inv, sg, qn }) => `<tr data-act="inv" data-id="${esc(inv.id)}"><td class="n">${esc(inv.date)}</td><td>${sg < 0 ? '↩️ مرتجع ' : ''}${esc(documentDisplayNo(inv))}</td><td>${esc(accName(inv.party) || '—')}</td><td class="n"><b>${fmt(sg * qn)}</b></td><td class="n">${fmt(m.price)}</td><td class="n">${fmt(sg * m.val)}</td></tr>`).join(''), '', 'sb-tbl') : ''));
  }

  if (type === 'dayprofit') {
    const day = okDate(q.day) ? q.day : today();
    filters = [{ k: 'day', l: 'اليوم', t: 'date' }]; vals.day = day;
    const P = dayProfit(day), T = P.T, C = esc(cur()), oc = oldOn();
    const shift = (d0, n) => { const d = new Date(d0 + 'T12:00'); d.setDate(d.getDate() + n); return isoLocal(d); };
    const link = d => `#/report/dayprofit?day=${d}`;
    const dName = d => new Date(d + 'T12:00').toLocaleDateString('ar', { weekday: 'long' });
    const cls = v => (v < 0 ? 'neg' : 'pos');
    const o = v => (oc ? `<small class="muted dp-old">بالقديم ${oldAmt(v)}</small>` : '');
    const oCol = v => (oc ? `<td class="n muted">${oldAmt(v)}</td>` : '');
    // دقة الربح: كل المبيعات إلها شراء؟ وإذا لأ، سعر الشراء يلي حسبنا فيه حقيقي؟
    const bad = P.est.filter(x => x.auto), nNeg = negItems().length;
    const estimateNote = profitEstimateNote(day, day);
    const acc100 = !P.est.length
      ? (estimateNote || '<p class="ok dp-ok">✅ الربح دقيق وفق الكلفة المسجلة؛ لم تُستخدم تكلفة تقديرية لهذا اليوم.</p>')
      : estimateNote + `<div class="pw-warn dp-est">⚠️ ${P.est.length} مادة بيع منها أكثر من الموجود في المستودع (أي أن فاتورة شراء لم تُسجَّل) — حُسبت الكمية الناقصة <b>بسعر الشراء</b>:
        <ul>${P.est.map(x => `<li><b>${esc(x.it.name)}</b>: ${fmt(x.qty)} × ${fmt(x.price)} = ${fmt(x.cost)} ${C}${x.auto ? ` <span class="bad">— ${x.auto === 'none' ? 'ليس لها سعر شراء' : 'سعر شرائها غير حقيقي (عُبّئ تلقائياً)'}</span>` : ''}</li>`).join('')}</ul>
        ${bad.length ? `<a href="#/report/autobuy?from=${esc(day)}&to=${esc(day)}">✏️ <u>اكتب سعر الشراء الحقيقي لـ ${bad.length} مادة</u> ليكون الربح دقيقاً</a><br>` : ''}
        ${nNeg ? '<a href="#/invoice/new?type=purchase&neg=1">🛒 <u>سجّل فاتورة الشراء المنسية</u> (شراء المواد السالبة)</a>' : ''}</div>`;
    // آخر 7 أيام لحد هاليوم
    const W = dayProfit(shift(day, -6), day).days;
    const week = Array.from({ length: 7 }, (_, i) => shift(day, i - 6)).reverse().map(d => {
      const x = W[d] || { sales: 0, cogs: 0, other: 0, exp: 0 }, g = r2(x.sales - x.cogs), n = r2(g + x.other - x.exp);
      return `<tr data-act="day" data-id="${d}" class="${d === day ? 'on' : ''}"><td>${esc(dName(d))} <small class="muted">${esc(d)}</small></td><td class="n">${fmt(x.sales)}</td><td class="n ${cls(g)}">${fmt(g)}</td><td class="n ${cls(n)}"><b>${fmt(n)}</b></td>${oCol(n)}</tr>`;
    }).join('');
    const line = (l, v, c = '') => `<tr class="${c}"><td>${l}</td><td class="n">${fmt(v)}</td>${oCol(v)}</tr>`;
    body = `<div class="day-nav"><a class="btn" href="${link(shift(day, -1))}">→ اليوم السابق</a><b>${esc(dName(day))} ${esc(day)}${day === today() ? ' (اليوم)' : ''}</b>${day < today() ? `<a class="btn" href="${link(shift(day, 1))}">اليوم التالي ←</a>` : '<span></span>'}</div>` +
      (!P.rows.length && !T.exp && !T.other ? '<p class="muted" style="text-align:center;padding:20px">لا توجد مبيعات ولا مصاريف في هذا اليوم.</p>' : acc100 + `
      <div class="kpis k2">
        ${kpi('صافي المبيعات (' + C + ')', fmt(T.sales) + o(T.sales), 'p')}
        ${kpi('كلفة البضاعة', fmt(T.cogs) + o(T.cogs), 'g')}
        ${kpi('ربح البضاعة', `<span class="${cls(T.gross)}">${fmt(T.gross)}</span>${o(T.gross)}`, 'a')}
        ${kpi('💰 صافي الربح', `<span class="${cls(T.net)}">${fmt(T.net)}</span>${o(T.net)}`, T.net < 0 ? 'r' : 'g')}
      </div>
      ${table(['البند', 'المبلغ', ...(oc ? ['بالقديم'] : [])],
        line(`المبيعات (${T.nSale} فاتورة، بعد الحسم)`, T.sale) +
        (T.ret ? line('ناقص: مرتجع المبيع', -T.ret) : '') +
        line('صافي المبيعات', T.sales, 'grp') +
        line('ناقص: كلفة البضاعة المباعة', -r2(T.cogs - T.adj)) +
        (T.adj ? line('ناقص: عجز بضاعة / فرق مرتجع شراء / قيود', -T.adj) : '') +
        line('ربح البضاعة', T.gross, 'grp') +
        P.exp.map(x => line('ناقص: ' + esc(x.name), -x.amt)).join('') +
        (T.other ? line('يُضاف: إيرادات أخرى', T.other) : ''),
        `<tr><td>${T.net >= 0 ? 'صافي الربح' : 'صافي الخسارة'}</td><td class="n ${cls(T.net)}">${fmt(Math.abs(T.net))}</td>${oc ? `<td class="n ${cls(T.net)}">${oldAmt(Math.abs(T.net))}</td>` : ''}</tr>`)}
      ${P.rows.length ? `<h3>الفواتير</h3>` + table(['الفاتورة', 'الزبون', 'المبلغ', 'الكلفة', 'الربح', 'النسبة'], P.rows.map(r => r.inv
        ? `<tr data-act="inv" data-id="${esc(r.inv.id)}"><td>${r.inv.type === 'saleReturn' ? '↩️ مرتجع ' : ''}${esc(documentDisplayNo(r.inv))}</td><td>${esc(accName(r.inv.party) || (r.inv.pay === 'cash' ? 'نقدي' : '—'))}</td><td class="n">${fmt(r.sales)}</td><td class="n">${fmt(r.cost)}</td><td class="n ${cls(r.profit)}">${fmt(r.profit)}</td><td class="n">${r.sales ? `<span dir="ltr">${fmt(r.profit / r.sales * 100)}%</span>` : ''}</td></tr>`
        : `<tr><td colspan="2">${esc(r.desc)}</td><td class="n">${r.sales ? fmt(r.sales) : ''}</td><td class="n">${fmt(r.cost)}</td><td class="n ${cls(r.profit)}">${fmt(r.profit)}</td><td></td></tr>`).join(''),
        `<tr><td colspan="2">المجموع</td><td class="n">${fmt(T.sales)}</td><td class="n">${fmt(T.cogs)}</td><td class="n ${cls(T.gross)}">${fmt(T.gross)}</td><td class="n">${T.sales ? `<span dir="ltr">${fmt(T.gross / T.sales * 100)}%</span>` : ''}</td></tr>`, 'dp-tbl') : ''}`) +
      `<h3>آخر 7 أيام</h3>` + table(['اليوم', 'المبيعات', 'ربح البضاعة', 'صافي الربح', ...(oc ? ['بالقديم'] : [])], week, '', 'dp-week');
  }

  if (type === 'custprofit') {
    const SORTS = { profit: 'الأكثر ربحاً', val: 'الأكثر سحب بضاعة (بالمبلغ)', qty: 'الأكثر سحب بضاعة (بالكمية)', margin: 'أعلى نسبة ربح', low: 'أضعف نسبة ربح' };
    const sort = SORTS[q.sort] ? q.sort : 'profit';
    filters = [F.from, F.to, { k: 'sort', l: 'الترتيب', t: 'select', opts: Object.entries(SORTS) }];
    vals.sort = sort;
    const C = custProfit(from, to), T = C.reduce((t, c) => ({ val: t.val + c.val, cost: t.cost + c.cost, qty: t.qty + c.qty }), { val: 0, cost: 0, qty: 0 });
    const tp = T.val - T.cost, avgM = T.val > 0 ? tp / T.val : 0;
    const pc = (x, y) => (y ? Math.round(x / y * 100) : 0);
    const P = m => `<span dir="ltr">${fmt(m * 100)}%</span>`;
    const key = { profit: c => c.profit, val: c => c.val, qty: c => c.qty, margin: c => c.margin, low: c => -c.margin }[sort];
    C.sort((a, b) => key(b) - key(a) || b.val - a.val);
    // التقييم: نسبة ربح الزبون مقارنة بالمتوسط — «سحب كتير وربح قليل» = من أكبر الزباين سحباً ونسبة ربحه أقل من نص المتوسط
    const byVal = [...C].sort((a, b) => b.val - a.val), bigN = Math.max(1, Math.ceil(C.length / 3));
    const big = new Set(byVal.slice(0, bigN).filter(c => c.val > 0).map(c => c.id));
    const rate = c => (c.profit < 0 ? ['r', '🔻 خسارة'] : avgM > 0 && c.margin < avgM * 0.5 ? (big.has(c.id) ? ['r', '⚠️ يسحب كثيراً بربح قليل'] : ['a', 'ربح ضعيف']) : avgM > 0 && c.margin >= avgM * 1.3 ? ['g', '⭐ ربح ممتاز'] : ['', 'عادي']);
    const warn = C.filter(c => rate(c)[1].startsWith('⚠️') || c.profit < 0);
    const top = [...C].sort((a, b) => b.profit - a.profit)[0], topV = byVal[0];
    const bar = (v, max, cls) => `<span class="cp-bar"><i class="${cls}" style="width:${max > 0 ? Math.max(0, Math.round(v / max * 100)) : 0}%"></i></span>`;
    const maxV = byVal[0] ? byVal[0].val : 0, maxP = Math.max(0, ...C.map(c => c.profit));
    const rows = C.map((c, i) => {
      const [cls, lbl] = rate(c);
      return `<tr ${c.acc ? `data-act="st" data-id="${esc(c.id)}"` : ''}><td class="n">${i + 1}</td><td><b>${esc(c.name)}</b></td>
        <td class="n">${c.n}</td><td class="n">${fmt(c.qty)}</td>
        <td class="n">${fmt(c.val)}${bar(c.val, maxV, 'v')}<small class="muted">${pc(c.val, T.val)}٪ من المبيعات</small></td>
        <td class="n ${c.profit < 0 ? 'neg' : 'pos'}">${fmt(c.profit)}${bar(c.profit, maxP, 'p')}<small class="muted">${pc(c.profit, tp)}٪ من الربح</small></td>
        <td class="n"><b>${c.val ? P(c.margin) : ''}</b></td>
        <td>${lbl === 'عادي' ? '<span class="muted">عادي</span>' : `<span class="tag ${cls}">${lbl}</span>`}</td>
        <td class="n">${c.acc && r2(c.debt) > 0 ? fmt(c.debt) : '—'}</td></tr>`;
    }).join('');
    body = !C.length ? '<p class="muted">لا توجد مبيعات في هذه الفترة.</p>' : profitEstimateNote(from, to) + `
      <div class="kpis k2">
        ${kpi('🏆 الأكثر ربحاً', `${esc(top.name)}<small class="muted cp-sub">ربح ${fmt(top.profit)} — نسبة ${P(top.margin)}</small>`, 'g')}
        ${kpi('📦 الأكثر سحب بضاعة', `${esc(topV.name)}<small class="muted cp-sub">مبيعات ${fmt(topV.val)} — نسبة ربح ${P(topV.margin)}</small>`, 'p')}
        ${kpi('متوسط نسبة الربح', `${P(avgM)}<small class="muted cp-sub">ربح ${fmt(tp)} من مبيعات ${fmt(T.val)}</small>`, 'a')}
        ${kpi('⚠️ سحب كثير بربح قليل', `${warn.length} زبون<small class="muted cp-sub">${warn.slice(0, 3).map(c => esc(c.name)).join('، ') || 'لا يوجد 👍'}</small>`, 'r')}
      </div>
      <p class="muted cp-help">الربح = سعر المبيع (بعد الحسم) ناقص كلفة البضاعة، والمرتجعات منقوصة. «ربح ضعيف» = نسبة ربحه أقل من نصف المتوسط، و«ربح ممتاز» = أعلى من المتوسط بـ ٣٠٪. اضغط على أي زبون لعرض كشف حسابه.</p>
      ${table(['#', 'الزبون', 'فواتير', 'الكمية', 'المبيعات', 'الربح', 'نسبة الربح', 'التقييم', 'الدين عليه'], rows,
      `<tr><td colspan="3">الإجمالي</td><td class="n">${fmt(T.qty)}</td><td class="n">${fmt(T.val)}</td><td class="n">${fmt(tp)}</td><td class="n">${P(avgM)}</td><td colspan="2"></td></tr>`, 'cp-tbl')}
      <div class="cp-cards">${C.map((c, i) => { const [cls, lbl] = rate(c); return `<div class="cp-card ${cls}" ${c.acc ? `data-act="st" data-id="${esc(c.id)}"` : ''}>
        <div class="cp-h"><b>${i + 1}. ${esc(c.name)}</b>${lbl === 'عادي' ? '' : `<span class="tag ${cls}">${lbl}</span>`}</div>
        <div class="cp-row"><span>📦 سحب بضاعة: <b>${fmt(c.val)}</b> <small class="muted">(${fmt(c.qty)} قطعة، ${c.n} فاتورة)</small></span><small class="muted">${pc(c.val, T.val)}٪</small></div>${bar(c.val, maxV, 'v')}
        <div class="cp-row"><span>💰 الربح: <b class="${c.profit < 0 ? 'neg' : 'pos'}">${fmt(c.profit)}</b> — نسبة <b>${P(c.margin)}</b></span><small class="muted">${pc(c.profit, tp)}٪</small></div>${bar(c.profit, maxP, 'p')}
        ${c.acc && r2(c.debt) > 0 ? `<small class="muted">💳 الدين عليه: ${fmt(c.debt)}</small>` : ''}</div>`; }).join('')}</div>`;
  }

  if (type === 'parties') {
    filters = [F.to];
    const RU = rollup(sums(null, to));
    const mk = (list, title) => {
      let t = 0;
      const rows = list.filter(a => r2(natural(a, RU[a.id]))).map(a => { const b = natural(a, RU[a.id]); t += b; return `<tr data-act="st" data-id="${a.id}"><td>${esc(a.name)}</td><td class="n">${esc(a.phone || '')}</td><td class="n">${fmt(b)}</td></tr>`; }).join('');
      return `<h3>${title}</h3>` + table(['الاسم', 'الهاتف', 'الرصيد'], rows, `<tr><td colspan="2">الإجمالي</td><td class="n">${fmt(t)}</td></tr>`);
    };
    body = `<div class="cols2"><div>${mk(customers(), 'العملاء (لنا عليهم)')}</div><div>${mk(suppliers(), 'الموردون (لهم علينا)')}</div></div>`;
  }

  view.innerHTML = head(R.t, `${waMsg ? '<button class="btn wa" data-act="wa">واتساب</button>' : ''}<button class="btn" data-act="print">🖨 طباعة</button><a class="btn" href="#/reports">رجوع</a>`) +
    (filters.length ? `<form class="card filters" id="flt">${filters.map(f => field(f, vals[f.k])).join('')}<button class="btn pri">عرض</button></form>` : '') +
    `<div class="card" id="rep">${body}</div>`;
  const flt = $('#flt', view);
  if (flt) {
    flt.onsubmit = e => { e.preventDefault(); const p = new URLSearchParams(new FormData(flt)); go(`#/report/${type}?${p}`); };
    $$('select', flt).forEach(s => (s.onchange = () => flt.requestSubmit()));
  }
  onAct(view, {
    print: () => printDoc(`<h3 class="ptitle">${R.t}</h3><div class="pmeta">${filters.some(f => f.k === 'from') ? `<span>من ${esc(vals.from)}</span>` : ''}${filters.some(f => f.k === 'to') ? `<span>إلى ${esc(vals.to)}</span>` : ''}</div>` + $('#rep', view).innerHTML),
    inv: id => go('#/invoice/' + id),
    day: d => go('#/report/dayprofit?day=' + d),
    sbg: id => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); p.set('g', id); p.delete('item'); go('#/report/soldby?' + p); },
    sbi: id => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); p.set('item', id); go('#/report/soldby?' + p); },
    st: id => go('#/report/statement?acc=' + id),
    wa: () => waSend(waAcc, waMsg),
    fixbuy: id => {
      const it = db.items.find(x => x.id === id), inp = $(`[data-buy="${id}"]`, view); if (!it || !inp) return;
      const b = r2(num(inp.value));
      if (b <= 0) return toast('اكتب سعر الشراء', 1);
      if (priceBad(it.sellPrice, b)) return toast(priceBadMsg(it.name, it.sellPrice, b), 1);
      const old = num(it.buyPrice);
      // فواتير «شراء المواد السالبة» انعملت بالسعر القديم: منسألك قبل ما نعدّلها (ممكن تكون مدفوعة للمورد)
      const invs = db.invoices.filter(i => i.early && i.type === 'purchase' && (i.cur || 'base') === 'base' && i.lines.some(l => l.item === id && num(l.price) === old));
      let fixInv = false;
      if (invs.length) {
        const lst = invs.slice(0, 8).map(i => `• فاتورة شراء رقم ${i.no} (${i.date})${i.party ? ' — ' + accName(i.party) : ''}${i.pay === 'cash' ? ' — نقدي (مدفوعة)' : paidBase(i) > 0 ? ' — عليها دفعة' : ''}`).join('\n');
        fixInv = confirm(`${it.name}: توجد ${invs.length} فاتورة «شراء المواد السالبة» فيها هذه المادة بالسعر القديم (${fmt(old)}):\n${lst}${invs.length > 8 ? '\n…' : ''}\n\nهل تريد تعديل سعرها فيها أيضاً إلى ${fmt(b)}؟ (يتغيّر مجموعها وحساب المورد)\n\n«إلغاء» = تُعدَّل بطاقة المادة فقط`);
      }
      it.buyPrice = b; delete it.autoBuy; it.buyOk = 1;
      let n = 0;
      if (fixInv) invs.forEach(i => i.lines.forEach(l => { if (l.item === id && num(l.price) === old) { l.price = b; n++; } }));
      save(); toast(`✅ ${it.name}: سعر الشراء ${fmt(b)}${n ? ' — وعُدّل في فاتورة شراء المواد السالبة' : ''}`); route();
    },
  });
};
