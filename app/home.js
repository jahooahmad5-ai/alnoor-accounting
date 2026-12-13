'use strict';
// دفتر — الرئيسية ودليل الحسابات
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- الرئيسية ------------------------- */
function sellerHome(view) {
  if (isCollector()) return collectorHome(view);
  const t = today(), mine = db.invoices.filter(i => i.type === 'sale' && i.date === t && i.rep === myRep());
  const tot = mine.reduce((s2, i) => s2 + invTotals(i).net * docRate(i), 0);
  view.innerHTML = head(`🧑‍💼 نقطة البيع — ${esc(myRep())}`, `<button class="btn pri sync-btn" id="homeSync" data-act="sync">🔄 مزامنة</button><span class="muted">${t}</span>`) + `
  <div class="quick dash-quick">
    <a href="#/invoice/new?type=sale" class="q main"><i>${ico('cart')}</i>فاتورة مبيع</a>
    <a href="#/invoices?t=sale" class="q"><i>${ico('receipt')}</i>فواتيري</a>
    <a href="#/vouchers?new=receipt" class="q"><i>${ico('in')}</i>قبض من زبون</a>
    <a href="#/vouchers" class="q"><i>${ico('book')}</i>سنداتي</a>
    ${carOn(myRep()) ? `<a href="#/car" class="q"><i>${ico('car')}</i>بضاعتي</a>` : ''}
  </div>
  <div class="kpis">${kpi('مبيعات اليوم', fmt(r2(tot)) + ' ' + esc(cur()))}${kpi('عدد فواتير اليوم', mine.length)}${kpi('مقبوضات اليوم', fmt(r2(db.vouchers.filter(v => v.type === 'receipt' && v.date === t && v.rep === myRep() && !v.inv).reduce((x, v) => x + num(v.amount) * docRate(v), 0))) + ' ' + esc(cur()))}</div>
  ${myBox() ? `<p class="muted" style="text-align:center">💰 ${esc(myBox().name)}</p>` : `<p class="bad" style="text-align:center">${NO_BOX}</p>`}
  ${installCardHtml()}
  <p class="muted" style="text-align:center;margin-top:14px">الإصدار ${APP_VERSION}${window.Cloud && Cloud.info().email && !/@pos\.daftar\.app$/.test(Cloud.info().email) ? ` — ${esc(Cloud.info().email)}` : ''}</p>
  <p style="text-align:center;margin-top:4px"><button class="btn" style="font-size:12px;opacity:.7" data-act="boss">🔑 دخول المدير</button></p>`;
  if (window.Cloud) {
    const ci = Cloud.info();
    if (ci.relink) view.insertAdjacentHTML('afterbegin', '<div class="card warn-card"><b>🔄 هذا الجهاز بحاجة إلى إعادة التفعيل من المدير</b><br><span class="muted">وصل الطلب إلى جهاز المدير. يمكنك متابعة البيع كالمعتاد، وتُرفع المبيعات تلقائياً بعد التفعيل.</span></div>');
    else if (!ci.linked && ci.posReq) view.insertAdjacentHTML('beforeend', '<div class="card warn-card"><b>📶 هذا الجهاز غير متصل بالسحابة حالياً</b><br><span class="muted">يمكنك متابعة البيع — المبيعات محفوظة وتُرفع تلقائياً عند عودة الإنترنت. إذا استمرت المشكلة، اطلب من المدير إرسال رابط نقطة البيع من جديد.</span></div>');
    else if (!ci.linked) { const c = document.createElement('div'); c.className = 'card'; view.appendChild(c); Cloud.card(c); }
  }
  bindInstall(view);
  if (!repName()) {
    modal('🧑‍💼 اسم المندوب', '<p class="muted">اكتب اسمك مرة واحدة — يظهر على كل فواتيرك.</p>' + fields([{ k: 'name', l: 'اسم المندوب', req: 1, full: 1 }]), {
      saveText: 'حفظ', onSave: d => { const n = String(d.name || '').trim(); if (!n) return false; localStorage.setItem(REP_KEY, n); route(); },
    });
  }
  onAct(view, {
    sync: async () => { if (!window.Cloud || !Cloud.info().linked) return toast('المزامنة غير مفعّلة — سجّل الدخول من الأسفل', 1); await Cloud.sync(true); route(); },
    boss: () => bossLogin(),
  });
  if (window.Cloud) Cloud.pill();
}

/* ---- موبايل محصّل الديون: زباينه بس (من السيرفر)، قديش عليهن، قبض دفعة، تذكير وكشف عالواتساب ---- */
function collectorHome(view) {
  const E = engine(), C = esc(cur()), t = today(), me = myRep();
  const list = customers().filter(a => !isWalkin(a.id)).map(a => debtInfo(a, E))
    .sort((x, y) => y.bal - x.bal || x.a.name.localeCompare(y.a.name, 'ar'));
  const total = r2(list.reduce((s, d) => s + Math.max(0, d.bal), 0));
  const got = r2(db.vouchers.filter(v => v.type === 'receipt' && v.date === t && v.rep === me).reduce((s, v) => s + num(v.amount) * docRate(v), 0));
  const ago = n => (n === 0 ? 'اليوم' : n === 1 ? 'أمس' : `قبل ${n} يوم`);
  const cards = list.map(d => {
    const a = d.a, cls = d.bal <= 0 ? 'g' : d.age > 90 ? 'r' : d.age > 30 ? 'a' : 'g';
    return `<div class="debt ${cls}" data-name="${esc(normAr(a.name + ' ' + (a.phone || '')))}">
      <div class="debt-top"><div><b>${esc(a.name)}</b>${a.phone ? ` <small class="muted" dir="ltr">${esc(a.phone)}</small>` : ''}</div>
        <div class="debt-amt">${d.bal > 0 ? fmt(d.bal) + ` <small>${C}</small>` : '<small>✅ مسدّد</small>'}${oldOn() && d.bal > 0 ? `<small class="muted">بالقديم ${oldAmt(d.bal)}</small>` : ''}</div></div>
      <div class="debt-tags">
        ${d.bal > 0 ? `<span class="tag ${cls}">⏳ عمر الدين: ${d.age ? d.age + ' يوم' : 'من اليوم'}</span>` : ''}
        <span class="tag">${d.lastPay ? '💵 آخر دفعة ' + ago(daysSince(d.lastPay)) : '💵 لم يدفع أي مرة'}</span>
        ${d.promise ? `<span class="tag ${promiseDue(d) ? 'r' : 'p'}">📅 وعد بالدفع ${d.promise === t ? 'اليوم' : esc(d.promise) + (promiseDue(d) ? ' — فات الموعد' : '')}</span>` : ''}
      </div>
      ${a.promiseNote ? `<p class="muted debt-note">📝 ${esc(a.promiseNote)}</p>` : ''}
      <div class="debt-acts">
        <button class="mini dpay" data-act="pay" data-id="${esc(a.id)}">📥 قبض دفعة</button>
        ${d.bal > 0 ? `<button class="mini wa" data-act="wa" data-id="${esc(a.id)}">🟢 تذكير</button>` : ''}
        <button class="mini" data-act="st" data-id="${esc(a.id)}">📄 كشف حساب</button>
      </div></div>`;
  }).join('');
  view.innerHTML = head(`💰 تحصيل الديون — ${esc(me)}`, `<button class="btn pri sync-btn" id="homeSync" data-act="sync">🔄 مزامنة</button><span class="muted">${t}</span>`) + `
    <div class="kpis">${kpi('الديون على زبائنك', `${fmt(total)} <small>${C}</small>`, 'p')}${kpi('المقبوض اليوم', `${fmt(got)} <small>${C}</small>`, 'g')}${kpi('عدد الزبائن', list.length)}</div>
    ${myBox() ? `<p class="muted" style="text-align:center">💰 تُسجَّل المبالغ في: <b>${esc(myBox().name)}</b> — <a href="#/vouchers">🧾 سنداتي</a></p>` : `<p class="bad" style="text-align:center">${NO_BOX}</p>`}
    ${list.length > 4 ? '<div class="debt-tools"><input class="search" id="q" placeholder="🔎 بحث بالاسم أو الهاتف"></div>' : ''}
    <div class="debts">${cards || '<div class="card empty">⏳ لم يصلك أي زبون بعد — اضغط 🔄 مزامنة، أو اطلب من المدير اختيار الزبائن لك</div>'}</div>
    ${installCardHtml()}
    <p class="muted" style="text-align:center;margin-top:14px">الإصدار ${APP_VERSION}</p>
    <p style="text-align:center;margin-top:4px"><button class="btn" style="font-size:12px;opacity:.7" data-act="boss">🔑 دخول المدير</button></p>`;
  const q = $('#q', view); if (q) q.oninput = e => { const s = normAr(e.target.value); $$('.debt', view).forEach(c => (c.style.display = c.dataset.name.includes(s) ? '' : 'none')); };
  bindInstall(view);
  onAct(view, {
    sync: async () => { if (!window.Cloud || !Cloud.info().linked) return toast('المزامنة غير مفعّلة', 1); await Cloud.sync(true); route(); },
    pay: id => sellerReceipt(id),
    wa: id => { const d = list.find(x => x.a.id === id); if (d) waSend(d.a, waDebtText(d)); },
    st: id => { const a = acc(id); if (a) collStatement(a); },
    boss: () => bossLogin(),
  });
  if (window.Cloud) Cloud.pill();
}
// كشف حساب الزبون على موبايل المحصّل (آخر الحركات مع الرصيد) — وبيبعته عالواتساب
function collStatement(a) {
  const rows = [];
  for (const e of engine().entries) for (const l of e.lines) if (l.acc === a.id) rows.push({ e, l });
  let run = 0;
  const lines = rows.map(x => { run = r2(run + natural(a, { dr: x.l.dr, cr: x.l.cr })); return { ...x, run }; });
  const last = lines.slice(-40).reverse();
  const tr = last.map(({ e, l, run }) => `<tr><td class="n">${esc(e.date)}</td><td>${esc(SRC[e.src] || '')} ${esc(e.no || '')}</td><td class="n">${l.dr ? fmt(l.dr) : ''}</td><td class="n">${l.cr ? fmt(l.cr) : ''}</td><td class="n">${fmt(run)}</td></tr>`).join('');
  const f = modal('📄 كشف حساب — ' + a.name, `<p><b>${balWords(a, run)}</b></p>${rows.length > last.length ? `<p class="muted">آخر ${last.length} حركة من ${rows.length}</p>` : ''}
    ${table(['التاريخ', 'الحركة', 'عليه', 'دفع', 'الرصيد'], tr)}`, { extra: '<button type="button" class="btn wa" id="stWa">🟢 واتساب</button>' });
  $('#stWa', f).onclick = () => { $('#dlg').close(); waSend(a, waStatementText(a, rows.length ? rows[0].e.date : today(), today(), rows, 0, run)); };
}
// دخول المدير على موبايل نقطة البيع / المحصّل (بيرجع دفتر كامل)
function bossLogin() {
  if (!window.Cloud) return;
  modal('🔑 دخول المدير', '<p class="muted">إيميل وكلمة سر <b>صاحب الشركة</b> — يعود البرنامج كاملاً على هذا الجهاز.</p>' + fields([{ k: 'email', l: 'الإيميل', t: 'email', req: 1, full: 1 }, { k: 'pw', l: 'كلمة السر', t: 'password', req: 1, full: 1 }]), {
    saveText: 'دخول',
    onSave: (d, f) => {
      const b = $('button.pri', f); b.disabled = true;
      Cloud.ownerSwitch(String(d.email).trim(), d.pw).then(() => $('#dlg').close()).catch(e => { toast(e.message, 1); b.disabled = false; });
      return false;
    },
  });
}

// قديش زاد على الحساب من فاتورة: الآجل ناقص الدفعة يلي معها (بالعملة الأساسية) — النقدي ما بيزيد شي
const invRest = i => (i.pay === 'cash' ? 0 : r2(invTotals(i).net * docRate(i) - paidBase(i)));
const restCell = x => `<td class="n rest ${x > 0 ? 'neg' : ''}">${x ? `<span dir="ltr">${x > 0 ? '+' : ''}${fmt(x)}</span>` : '<span class="muted">—</span>'}</td>`;
// فواتير نقطة البيع (المندوبين) لليوم بجدول لحالها: قديش انباع، قديش انقبض، وقديش زاد على حسابات الزباين
function posTodayCard() {
  if (!db.invoices.some(i => i.rep)) return '';
  const t = today();
  const list = db.invoices.filter(i => i.rep && i.date === t).sort((a, b) => (b.created || 0) - (a.created || 0));
  const reps = new Set(list.map(i => i.rep));
  let S = 0, P = 0, A = 0;
  const rows = list.map(i => {
    const net = r2(invTotals(i).net * docRate(i)), added = invRest(i), paid = r2(net - added);
    S += net; P += paid; A += added;
    return `<tr data-act="open" data-id="${esc(i.id)}"><td class="n">${esc(i.stockOnly?'—':i.no)}<br><small>${esc(documentSeries(i))}</small></td><td>${esc(accName(i.party) || WALKIN_NAME)}${reps.size > 1 ? `<br><small class="badge rep">${esc(i.rep)}</small>` : ''}</td>
      <td class="n">${fmt(net)}</td><td class="n">${fmt(paid)}</td>${restCell(added)}</tr>`;
  }).join('');
  const C = esc(cur());
  return `<div class="card pos-today"><h3>🧑‍💼 فواتير نقطة البيع — اليوم <span><a class="mini" href="#/report/soldby?rep=${encodeURIComponent([...reps][0] || db.invoices.find(i => i.rep).rep)}">📦 بالمواد</a> <a class="mini" href="#/invoices?t=sale&rep=${encodeURIComponent([...reps][0] || db.invoices.find(i => i.rep).rep)}">كلها ←</a></span></h3>
    <div class="kpis k3">${kpi('مبيعات (' + C + ')', fmt(r2(S)), 'p')}${kpi('المقبوض (' + C + ')', fmt(r2(P)), 'g')}${kpi('أُضيف على الزبائن', fmt(r2(A)), 'r')}</div>
    ${table(['الرقم', 'الزبون', 'الصافي', 'دفع', 'أُضيف إلى حسابه'], rows,
      list.length ? `<tr><td colspan="2">المجموع (${list.length} فاتورة)</td><td class="n">${fmt(r2(S))}</td><td class="n">${fmt(r2(P))}</td><td class="n">${fmt(r2(A))}</td></tr>` : '')}</div>`;
}
/* ------------------------- لوحة التحكم (الرئيسية) -------------------------
   كل الأرقام بمرور واحد على القيود والفواتير وحركات المستودع، ومحفوظة مع المحرّك (أي «حفظ» بيعيد حسابها).
   الربح من القيود نفسها متل «الأرباح اليومية» و«قائمة الدخل»: المبيعات − كلفة البضاعة = ربح البضاعة،
   وبعدين + الإيرادات الأخرى − المصاريف = صافي الربح. */
// المبالغ الكبيرة بلوحة التحكم بلا كسور (التقارير والفواتير بتضل دقيقة بالقرش)
const fmt0 = v => fmt(Math.abs(v) >= 1000 ? Math.round(v) : v);
const monthStart = (t, back) => { const d = new Date(t.slice(0, 7) + '-01T12:00'); d.setMonth(d.getMonth() - back); return isoLocal(d); };
function dashData() {
  const E = engine(), t = today();
  if (E.dash && E.dash.t === t) return E.dash;
  const mo = t.slice(0, 7) + '-01', y = t.slice(0, 4) + '-01-01', yest = daysAgo(1);
  const pm = monthStart(t, 1), pmLast = new Date(+pm.slice(0, 4), +pm.slice(5, 7), 0).getDate();
  const pmTo = pm.slice(0, 8) + String(Math.min(+t.slice(8), pmLast)).padStart(2, '0'); // نفس اليوم من الشهر الماضي (للمقارنة العادلة)
  const from = [monthStart(t, 11), daysAgo(29), y].sort()[0];
  // نوع كل حساب: مبيعات، إيرادات أخرى، كلفة، مصاريف، نقدية — مرة وحدة لكل حساب
  const CAT = new Map();
  const cat = id => {
    let c = CAT.get(id);
    if (c === undefined) { c = isUnder(id, 'sales') ? 's' : isUnder(id, 'revenue') ? 'o' : isUnder(id, 'cogs') ? 'c' : isUnder(id, 'expenses') ? 'x' : isUnder(id, 'cashGroup') ? 'k' : ''; CAT.set(id, c); }
    return c;
  };
  const days = {};
  let cashIn = 0, cashOut = 0;
  for (const e of E.entries) {
    if (e.date < from) continue;
    let s = 0, c = 0, o = 0, x = 0, k = 0;
    for (const l of e.lines) {
      const ct = cat(l.acc); if (!ct) continue;
      const v = num(l.dr) - num(l.cr);
      if (ct === 's') s -= v; else if (ct === 'o') o -= v; else if (ct === 'c') c += v; else if (ct === 'x') x += v; else k += v;
    }
    if (s || c || o || x) { const d = days[e.date] || (days[e.date] = { s: 0, c: 0, o: 0, x: 0 }); d.s += s; d.c += c; d.o += o; d.x += x; }
    // حركة الصندوق اليوم (التحويل بين صندوقين صافيه صفر — ما بينحسب دخل ولا خرج)
    if (e.date === t && Math.abs(k) > 0.004) { if (k > 0) cashIn += k; else cashOut -= k; }
  }
  const sum = (a, b) => {
    const r = { s: 0, c: 0, o: 0, x: 0 };
    for (const d in days) if (d >= a && (!b || d <= b)) { const v = days[d]; r.s += v.s; r.c += v.c; r.o += v.o; r.x += v.x; }
    return { s: r2(r.s), g: r2(r.s - r.c), n: r2(r.s - r.c + r.o - r.x) };
  };
  // الفواتير: العدد اليوم والشهر، نقدي/آجل، والمشتريات
  const n = { today: 0, cashT: 0, creditT: 0, month: 0, buyN: 0 };
  let cash = 0, credit = 0, cashN = 0, creditN = 0, buy = 0;
  for (const i of db.invoices) {
    if (i.date < mo) continue;
    if (i.type === 'sale') {
      if (i.date === t) { n.today++; if (i.pay === 'cash') n.cashT++; else n.creditT++; }
      n.month++;
      const v = invTotals(i).net * docRate(i);
      if (i.pay === 'cash') { cash += v; cashN++; } else { credit += v; creditN++; }
    } else if (i.type === 'purchase' || i.type === 'purchaseReturn') {
      buy += invTotals(i).net * docRate(i) * (i.type === 'purchase' ? 1 : -1);
      if (i.type === 'purchase') n.buyN++;
    }
  }
  // حركة المستودع هذا الشهر + الأكثر مبيعاً
  let inQ = 0, inV = 0, outQ = 0, outV = 0;
  const top = {};
  for (const m of E.moves) {
    if (m.date < mo) continue;
    if (m.kind === 'purchase') { inQ += m.in; inV += m.val; }
    else if (m.kind === 'saleReturn') { inQ += m.in; inV += m.cost; }
    else if (m.kind === 'sale' || m.kind === 'purchaseReturn' || m.kind === 'loss') { outQ += m.out; outV += m.cost; }
    if (m.kind === 'sale' || m.kind === 'saleReturn') {
      const sg = m.kind === 'sale' ? 1 : -1, x = top[m.item] || (top[m.item] = { v: 0, q: 0 });
      x.v += sg * m.val; x.q += sg * (m.out || m.in);
    }
  }
  const IT = new Map(db.items.map(it => [it.id, it]));
  const tops = Object.entries(top).filter(([, x]) => x.v > 0.004).sort((a, b) => b[1].v - a[1].v).slice(0, 5)
    .map(([id, x]) => ({ id, name: (IT.get(id) || {}).name || '؟', v: r2(x.v), q: r2(x.q) }));
  // سلاسل الرسم: آخر 30 يوم (يومي) وآخر 12 شهر (شهري)
  const zero = { s: 0, c: 0, o: 0, x: 0 }, pt = v => ({ s: r2(v.s), g: r2(v.s - v.c), n: r2(v.s - v.c + v.o - v.x) });
  const d30 = Array.from({ length: 30 }, (_, i) => { const d = daysAgo(29 - i); return { k: d, ...pt(days[d] || zero) }; });
  const mon = {};
  for (const d in days) { const k = d.slice(0, 7), v = days[d], m = mon[k] || (mon[k] = { s: 0, c: 0, o: 0, x: 0 }); m.s += v.s; m.c += v.c; m.o += v.o; m.x += v.x; }
  const m12 = Array.from({ length: 12 }, (_, i) => { const k = monthStart(t, 11 - i).slice(0, 7); return { k, ...pt(mon[k] || zero) }; });
  return (E.dash = {
    t, mo, pm, pmTo, today: sum(t, t), yest: sum(yest, yest), month: sum(mo), prev: sum(pm, pmTo), year: sum(y),
    n, cash: r2(cash), credit: r2(credit), cashN, creditN, buy: r2(buy), cashIn: r2(cashIn), cashOut: r2(cashOut),
    inQ: r2(inQ), inV: r2(inV), outQ: r2(outQ), outV: r2(outV), tops, d30, m12,
  });
}

/* ---- رسم المبيعات والأرباح: أعمدة للمبيعات وخط لربح البضاعة على نفس المحور (نفس العملة) ----
   الوقت من اليسار لليمين (الأحدث يمين) متل كل الرسوم المالية، ومع مؤشر بيتبع الإصبع/الماوس وبالأسهم من الكيبورد */
const AR_DATE = o => { try { return new Intl.DateTimeFormat('ar-SY-u-nu-latn', o); } catch (e) { return { format: d => isoLocal(d) }; } };
const CH = { s: '#22508c', g: '#12a370' };
function chartPoints(D, range) {
  const wd = AR_DATE({ weekday: 'short' }), full = AR_DATE({ weekday: 'long', day: 'numeric', month: 'long' });
  const mn = AR_DATE({ month: 'short' }), my = AR_DATE({ month: 'long', year: 'numeric' });
  if (range === '12') return D.m12.map(p => { const d = new Date(p.k + '-01T12:00'); return { ...p, lab: mn.format(d), tip: my.format(d) }; });
  const list = range === '7' ? D.d30.slice(-7) : D.d30;
  return list.map(p => { const d = new Date(p.k + 'T12:00'); return { ...p, lab: range === '7' ? wd.format(d) : String(d.getDate()), short: String(d.getDate()), tip: full.format(d) + (p.k === D.t ? ' (اليوم)' : '') }; });
}
function niceScale(lo, hi) {
  if (hi - lo < 1e-9) hi = lo + 1;
  const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step, ticks = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { a, b, ticks };
}
function drawChart(box, pts) {
  const W = Math.max(260, box.clientWidth), H = box.clientHeight || 240, N = pts.length;
  const hiV = Math.max(0, ...pts.map(p => Math.max(p.s, p.g))), loV = Math.min(0, ...pts.map(p => Math.min(p.s, p.g)));
  const sc = niceScale(loV, hiV), big = Math.max(Math.abs(sc.a), Math.abs(sc.b));
  const div = big >= 1e6 ? 1e6 : big >= 1e4 ? 1e3 : 1;
  const tl = v => fmt(v / div);
  const padL = Math.max(...sc.ticks.map(v => tl(v).length)) * 7 + 14, padR = 6, padT = 18, padB = 26;
  const pw = W - padL - padR, ph = H - padT - padB, slot = pw / N, bw = Math.max(3, Math.min(24, slot * 0.6));
  const Y = v => padT + ph - ((v - sc.a) / (sc.b - sc.a)) * ph, X = i => padL + slot * i + slot / 2, y0 = Y(0);
  // أسماء المحور: إذا ما وسعت كلها منستعمل الأقصر (رقم اليوم)، وإلا منخفّفها (كل تاني أو تالت اسم)
  const labW = k => Math.max(...pts.map(p => String(p[k] || '').length)) * 6 + 10;
  const lk = labW('lab') > slot && pts[0].short && labW('short') <= slot ? 'short' : 'lab';
  const step = Math.max(1, Math.ceil(labW(lk) / slot));
  const bar = (x, v) => {
    const y1 = Y(v), h = Math.abs(y0 - y1); if (h < 0.5) return '';
    const r = Math.min(4, h, bw / 2), up = y1 < y0, yy = up ? y1 + r : y1 - r, x0 = x - bw / 2, x1 = x + bw / 2;
    return `M${x0},${y0}V${yy}Q${x0},${y1} ${x0 + r},${y1}H${x1 - r}Q${x1},${y1} ${x1},${yy}V${y0}Z`;
  };
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.g).toFixed(1)}`).join('');
  const unit = div === 1e6 ? 'بالملايين' : div === 1e3 ? 'بالآلاف' : '';
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="direction:ltr" aria-hidden="true">
    <g class="grid">${sc.ticks.map(v => `<line x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}"${v === 0 ? ' class="zero"' : ''}/><text x="${padL - 8}" y="${Y(v) + 4}" text-anchor="end">${tl(v)}</text>`).join('')}</g>
    ${unit ? `<text class="unit" x="0" y="9" text-anchor="start">${unit}</text>` : ''}
    <g class="xl">${pts.map((p, i) => (i % step === (N - 1) % step ? `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${esc(p[lk])}</text>` : '')).join('')}</g>
    <line class="xh" x1="0" x2="0" y1="${padT}" y2="${padT + ph}" visibility="hidden"/>
    <g class="bars">${pts.map((p, i) => `<path class="bar" data-i="${i}" d="${bar(X(i), p.s)}"/>`).join('')}</g>
    <path class="ln" d="${line}"/>
    ${N <= 12 ? `<g class="dots">${pts.map((p, i) => `<circle class="dot" cx="${X(i)}" cy="${Y(p.g)}" r="4"/>`).join('')}</g>` : ''}
    <circle class="dot hov" r="5" visibility="hidden"/>
  </svg><div class="chart-tip" hidden></div>`;
  const svg = box.firstElementChild, tip = box.lastElementChild, xh = $('.xh', svg), hv = $('.hov', svg);
  const C = esc(cur());
  let cur0 = -1;
  const show = i => {
    if (i < 0 || i >= N) return hide();
    cur0 = i; const p = pts[i], x = X(i);
    $$('.bar', svg).forEach((b, j) => b.classList.toggle('on', j === i));
    xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
    hv.setAttribute('cx', x); hv.setAttribute('cy', Y(p.g)); hv.setAttribute('visibility', 'visible');
    tip.innerHTML = `<b>${esc(p.tip)}</b><div><i style="background:${CH.s}"></i><strong dir="ltr">${fmt0(p.s)}</strong> <span>المبيعات</span></div>
      <div><i class="lk" style="background:${CH.g}"></i><strong dir="ltr">${fmt0(p.g)}</strong> <span>ربح البضاعة</span></div>
      <div class="tip-n">صافي الربح: <strong dir="ltr">${fmt0(p.n)}</strong> <small>${C}</small></div>`;
    tip.hidden = false;
    const tw = tip.offsetWidth, left = Math.min(Math.max(x, tw / 2 + 2), W - tw / 2 - 2);
    tip.style.left = left + 'px'; tip.style.top = Math.max(Math.min(Y(Math.max(p.s, p.g, 0)), y0), padT) + 'px';
  };
  const hide = () => { cur0 = -1; tip.hidden = true; xh.setAttribute('visibility', 'hidden'); hv.setAttribute('visibility', 'hidden'); $$('.bar.on', svg).forEach(b => b.classList.remove('on')); };
  const at = e => { const r = svg.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) * (W / r.width) - padL) / slot); };
  svg.onpointermove = svg.onpointerdown = e => show(at(e));
  svg.onpointerleave = e => { if (e.pointerType === 'mouse') hide(); };
  box.onkeydown = e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); show(Math.min(N - 1, Math.max(0, (cur0 < 0 ? N : cur0) + (e.key === 'ArrowRight' ? 1 : -1)))); }
    else if (e.key === 'Escape') hide();
  };
  box.onblur = hide;
}
// نفس أرقام الرسم كجدول (للقراءة الدقيقة أو بلا رسم)
const chartTable = pts => table(['الفترة', 'المبيعات', 'ربح البضاعة', 'صافي الربح'], pts.slice().reverse().map(p =>
  `<tr><td>${esc(p.tip)}</td><td class="n">${fmt(p.s)}</td><td class="n ${p.g < 0 ? 'neg' : ''}">${fmt(p.g)}</td><td class="n ${p.n < 0 ? 'neg' : ''}">${fmt(p.n)}</td></tr>`).join(''), '', 'chart-tbl');
let dashRO = null;
function dashChart(view, D) {
  const box = $('#chart', view), sumBox = $('#chartSum', view), tableBox = $('#chartTblBox', view), tb = $('#chartTbl', view);
  if (!box || !sumBox || !tableBox || !tb) return;
  const active = () => box.isConnected && view.contains(box) && view.contains(sumBox) && view.contains(tableBox);
  const RK = 'daftar_dash_range';
  let range = ['7', '30', '12'].includes(localStorage.getItem(RK)) ? localStorage.getItem(RK) : '30';
  const paint = () => {
    // A queued resize frame can run after navigation or a fresh dashboard render.
    if (!active()) return;
    const pts = chartPoints(D, range), C = esc(cur());
    const tot = pts.reduce((a, p) => ({ s: a.s + p.s, g: a.g + p.g, n: a.n + p.n }), { s: 0, g: 0, n: 0 });
    const mg = tot.s > 0 ? Math.round((tot.g / tot.s) * 100) : 0;
    sumBox.innerHTML = `<div><span>المبيعات</span><b><span dir="ltr">${fmt0(tot.s)}</span> <small>${C}</small></b></div>
      <div><span>ربح البضاعة</span><b class="${tot.g < 0 ? 'neg' : ''}" dir="ltr">${fmt0(tot.g)}</b></div>
      <div><span>صافي الربح</span><b class="${tot.n < 0 ? 'neg' : ''}" dir="ltr">${fmt0(tot.n)}</b></div>
      <div><span>هامش الربح</span><b dir="ltr">${mg}%</b></div>`;
    $$('#rangeSeg button', view).forEach(b => b.classList.toggle('on', b.dataset.r === range));
    box.setAttribute('aria-label', `المبيعات وربح البضاعة — ${range === '12' ? 'آخر 12 شهراً' : `آخر ${range} يوماً`}. استعمل الأسهم للتنقّل بين الأيام.`);
    if (!tot.s && !tot.g) { box.innerHTML = `<div class="chart-empty">${ico('chart')}<span>لا توجد مبيعات في هذه الفترة بعد</span></div>`; }
    else drawChart(box, pts);
    tableBox.innerHTML = chartTable(pts);
  };
  $$('#rangeSeg button', view).forEach(b => (b.onclick = () => { range = b.dataset.r; localStorage.setItem(RK, range); paint(); }));
  tb.onclick = () => { if (!active()) return; const on = tb.getAttribute('aria-pressed') !== 'true'; tb.setAttribute('aria-pressed', on); tableBox.hidden = !on; box.hidden = on; if (!on) paint(); };
  paint();
  if (dashRO) dashRO.disconnect();
  if (window.ResizeObserver) {
    let w = box.clientWidth, raf = 0;
    const observer = new ResizeObserver(() => {
      if (!active()) { cancelAnimationFrame(raf); observer.disconnect(); return; }
      if (Math.abs(box.clientWidth - w) < 2 || box.hidden) return;
      w = box.clientWidth; cancelAnimationFrame(raf); raf = requestAnimationFrame(paint);
    });
    dashRO = observer;
    observer.observe(box);
  }
}
// بطاقة رقم بلوحة التحكم: العنوان والأيقونة، الرقم، وسطر صغير تحته (مقارنة أو تفاصيل)
const dk = o => { const tg = o.href ? 'a' : 'div'; return `<${tg}${o.href ? ` href="${o.href}"` : ''} class="dk ${o.c || ''}"><div class="dk-h"><span>${o.l}</span><i class="dk-ic">${ico(o.i)}</i></div><b class="dk-v">${o.v}</b><div class="dk-s">${o.s || ''}</div></${tg}>`; };
const dDelta = (now, before) => {
  if (!before) return '';
  const p = Math.round(((now - before) / Math.abs(before)) * 100);
  return `<span class="${p > 0 ? 'up' : p < 0 ? 'down' : 'flat'}" dir="ltr">${p > 0 ? '▲' : p < 0 ? '▼' : ''}${Math.abs(p) > 999 ? '999+' : Math.abs(p)}%</span>`;
};
const hello = () => { const h = new Date().getHours(); return h < 12 ? 'صباح الخير' : 'مساء الخير'; };
V.home = (id, q, view) => {
  setTimeout(repSeenFill); // آخر شي وصل من موبايل كل مندوب (من آخر مزامنة)
  if (isSeller()) return sellerHome(view);
  ensureAllRepBoxes();
  const R = rollAll();
  const bal = i => natural(acc(i), R[i]);
  const D = dashData(), t = today(), C = esc(cur());
  const st = engine().stock;
  const low = db.items.filter(i => num(i.minQty) > 0 && (st[i.id]?.qty || 0) <= num(i.minQty));
  const shortages=stockShortages(st,db.items);
  const neg=shortages.filter(x=>x.total<0).length;
  const inStock = db.items.filter(i => !i.hidden && (st[i.id]?.qty || 0) > 1e-9).length;
  const recent = db.invoices.filter(i => !i.rep).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, 8);
  const nDebt = customers().filter(a => partyBal(a) > 0.004).length, nOwe = suppliers().filter(a => partyBal(a) > 0.004).length;
  const money = v => `<span dir="ltr">${fmt0(v)}</span> <small>${C}</small>`;
  const sgn = v => `<span class="${v < 0 ? 'neg' : ''}" dir="ltr">${fmt0(v)}</span>`;
  const dLong = AR_DATE({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const pay = D.cash + D.credit, cashPct = pay > 0 ? Math.round((D.cash / pay) * 100) : 0;
  const maxTop = D.tops.length ? D.tops[0].v : 1;
  const ym = `from=${D.mo}&to=${t}`;

  view.innerHTML = `<div class="ph dash-hello"><div><h1>الرئيسية</h1><p>${hello()}${db.settings.company ? ' — ' + esc(db.settings.company) : ''}<span class="dh-date"> · ${esc(dLong)}</span>
      <button type="button" class="fx-chip" data-act="rate" title="تعديل سعر الصرف">${ico('fx')} ${esc(FX().sym)} = ${FX().rate ? fmt(FX().rate) + ' ' + C : '<span class="bad">غير محدد</span>'}</button></p></div>
    <div class="acts"><button class="btn pri sync-btn" id="homeSync" data-act="sync">🔄 مزامنة</button>${(() => {
    // مع السحابة: النسخة اليومية بتنعمل لحالها، فالتذكير بنسخة «برا السحابة» كل أسبوع (إذا صار شي لحساب السحابة نفسه)
    if (window.Cloud && Cloud.info().owner) {
      const ex = extBackup(), old = Date.now() - ex > EXT_EVERY, days = Math.floor((Date.now() - ex) / 864e5);
      return `<button class="btn sync-btn ${old ? 'warn pri' : 'ok'}" data-act="backup" title="نسخة خارج السحابة (درايف، واتساب، إيميل)">💾 ${old ? (ex ? 'مضى أكثر من أسبوع دون نسخة خارج السحابة' : 'لا توجد أي نسخة خارج السحابة') : 'نسخة احتياطية — ' + (days < 1 ? 'اليوم ✓' : `من ${days} يوم ✓`)}</button>`;
    }
    const lb = lastBackup(), old = Date.now() - lb > 864e5; return `<button class="btn sync-btn ${old ? 'warn pri' : 'ok'}" data-act="backup">💾 نسخة احتياطية${lb ? (old ? ' — منذ أكثر من يوم' : ' — اليوم ✓') : ' — لا توجد أي نسخة'}</button>`; })()}</div></div>
  <div class="quick dash-quick">
    <a href="#/invoice/new?type=sale" class="main"><i>${ico('cart')}</i>فاتورة مبيع</a>
    <a href="#/invoice/new?type=purchase"><i>${ico('truck')}</i>فاتورة شراء</a>
    <a href="#/voucher/new?type=receipt&mode=cust" class="hot"><i>${ico('in')}</i>دفعة من زبون</a>
    <a href="#/vouchers?new=payment"><i>${ico('out')}</i>سند دفع</a>
    <a href="#/debts"><i>${ico('users')}</i>الديون</a>
    <a href="#/report/dayprofit"><i>${ico('coins')}</i>الأرباح اليومية</a>
    <a href="#/report/soldby"><i>${ico('chart')}</i>المبيعات حسب المادة</a>
    <a href="#/reports"><i>${ico('pie')}</i>التقارير</a>
  </div>
  ${(() => { const n = outboxDocs().length; return n ? `<a class="card ob-home" href="#/outbox">📤 <b>${n} رسالة من المندوب</b> بانتظار إرسالها إلى الزبائن من جهازك ← <u>فتح</u></a>` : ''; })()}
  ${(() => { const n = debtors().filter(promiseDue).length; return n ? `<a class="card ob-home" href="#/debts?f=due">📅 <b>${n} زبون</b> موعد دفعتهم اليوم أو قد فات ← <u>الديون</u></a>` : ''; })()}
  ${shortages.length ? `<a class="card ob-home" href="#/report/stock" style="border:2px solid #b45309"><b>⚠️ عجز مخزون: ${shortages.length} مادة</b><br><small>الكميات الحالية أو كميات أحد المواقع بالسالب. المبيعات محفوظة؛ راجع الجرد والحركات ولا تسجّل شراءً إلا إذا حصل فعلياً. ← مراجعة المخزون</small></a>` : ''}
  <div class="dk-grid">
    ${dk({ l: 'مبيعات اليوم', i: 'cart', c: 'g', href: '#/report/dayprofit', v: money(D.today.s), s: D.yest.s ? `${dDelta(D.today.s, D.yest.s)} عن أمس` : `${D.n.today} فاتورة اليوم` })}
    ${dk({ l: 'مبيعات هذا الشهر', i: 'trend', c: 'b', href: `#/report/soldby?${ym}`, v: money(D.month.s), s: D.prev.s ? `${dDelta(D.month.s, D.prev.s)} عن الشهر الماضي` : `${D.n.month} فاتورة` })}
    ${dk({ l: 'المشتريات — هذا الشهر', i: 'truck', c: 'a', href: '#/invoices?t=purchase', v: money(D.buy), s: `${D.n.buyN} فاتورة شراء` })}
    ${dk({ l: 'صافي ربح الشهر', i: 'coins', c: D.month.n < 0 ? 'r' : 'g', href: `#/report/income?${ym}`, v: sgn(D.month.n), s: `صافي ربح السنة: <b>${sgn(D.year.n)}</b>` })}
    ${dk({ l: 'رصيد الصندوق', i: 'wallet', c: 'p', href: '#/cash', v: money(bal('cashGroup')), s: D.cashIn || D.cashOut ? `اليوم: <span class="pos" dir="ltr">+${fmt0(D.cashIn)}</span> <span class="neg" dir="ltr">−${fmt0(D.cashOut)}</span>` : 'صندوق + بنك' })}
    ${dk({ l: 'ديون العملاء (لنا)', i: 'users', c: 'a', href: '#/debts', v: money(bal('customers')), s: `${nDebt} زبون مدين` })}
    ${dk({ l: 'المستحق للموردين (علينا)', i: 'store', c: 'r', href: '#/parties?t=s', v: money(bal('suppliers')), s: `${nOwe} مورد` })}
    ${dk({ l: 'فواتير المبيع اليوم', i: 'receipt', c: 'p', href: '#/invoices?t=sale', v: `${D.n.today} <small>فاتورة</small>`, s: `نقدي ${D.n.cashT} · آجل ${D.n.creditT} · الشهر ${D.n.month}` })}
  </div>
  <div class="dash-row">
    <div class="card">
      <div class="card-h"><h3>${ico('chart')} المبيعات والأرباح</h3>
        <div class="acts"><div class="seg" id="rangeSeg" role="group" aria-label="الفترة"><button type="button" data-r="7">7 أيام</button><button type="button" data-r="30">30 يوماً</button><button type="button" data-r="12">12 شهراً</button></div>
        <button type="button" class="icon-btn sm" id="chartTbl" aria-pressed="false" title="عرض الأرقام كجدول">${ico('layers')}</button></div></div>
      <div class="chart-sum" id="chartSum"></div>
      <div class="chart" id="chart" tabindex="0" role="img"></div>
      <div id="chartTblBox" class="chart-tbl-box" hidden></div>
      <div class="legend"><span><i style="background:${CH.s}"></i>المبيعات</span><span><i class="lk" style="background:${CH.g}"></i>ربح البضاعة</span><span class="muted">العملة: ${C} — مرّر على الرسم لرؤية تفاصيل كل يوم</span></div>
    </div>
    <div class="card">
      <div class="card-h"><h3>${ico('cash')} طريقة الدفع <small>— مبيعات هذا الشهر</small></h3></div>
      ${pay > 0 ? `<div class="split" role="img" aria-label="نقدي ${cashPct}٪، آجل ${100 - cashPct}٪">${cashPct ? `<i style="flex:${cashPct};background:#12a370"></i>` : ''}${cashPct < 100 ? `<i style="flex:${100 - cashPct};background:#d97706"></i>` : ''}</div>
      <div class="split-l">
        <a href="#/invoices?t=sale&pay=cash"><span><i style="background:#12a370"></i>نقدي <small>${D.cashN} فاتورة</small></span><b>${fmt0(D.cash)}</b><em dir="ltr">${cashPct}%</em></a>
        <a href="#/invoices?t=sale&pay=credit"><span><i style="background:#d97706"></i>آجل <small>${D.creditN} فاتورة</small></span><b>${fmt0(D.credit)}</b><em dir="ltr">${100 - cashPct}%</em></a>
      </div>` : '<p class="muted">لا توجد مبيعات هذا الشهر بعد.</p>'}
      <div class="card-h" style="margin-top:20px"><h3>${ico('tag')} الأكثر مبيعاً <small>— هذا الشهر</small></h3><a class="mini" href="#/report/soldby?${ym}">الكل ←</a></div>
      ${D.tops.length ? `<div class="top-list">${D.tops.map((x, k) => `<a href="#/report/itemcard?item=${encodeURIComponent(x.id)}&${ym}"><span class="rk">${k + 1}</span><b>${esc(x.name)}</b><em>${fmt0(x.v)}</em><span class="tb"><i style="width:${Math.max(3, (x.v / maxTop) * 100).toFixed(1)}%"></i></span></a>`).join('')}</div>` : '<p class="muted">ستظهر هنا المواد الأكثر مبيعاً.</p>'}
    </div>
  </div>
  <div class="card dash-mv">
    <div class="card-h"><h3>${ico('boxes')} ملخص حركة المخزون <small>— هذا الشهر</small></h3><a class="mini" href="#/stock">إدارة المخزون ←</a></div>
    <div class="mv-grid">
      <a class="mv in" href="#/invoices?t=purchase"><span>${ico('in')}وارد (مشتريات ومرتجعات)</span><b>${fmt(D.inQ)} <small>قطعة</small></b><small>بقيمة ${fmt0(D.inV)} ${C}</small></a>
      <a class="mv out" href="#/report/soldby?${ym}"><span>${ico('out')}صادر (مبيعات)</span><b>${fmt(D.outQ)} <small>قطعة</small></b><small>بالكلفة ${fmt0(D.outV)} ${C}</small></a>
      <a class="mv val" href="#/report/stock"><span>${ico('coins')}قيمة المخزون</span><b dir="ltr">${fmt0(bal('inventory'))}</b><small>${inStock} صنف متوفر</small></a>
      <a class="mv warn" href="#/report/stock"><span>${ico('alert')}نواقص المخزون</span><b>${low.length}</b><small>تحت الحد الأدنى${neg ? ` · ${neg} بالسالب` : ''}</small></a>
    </div>
  </div>
  ${(() => { const bx = postable().filter(a => a.repBox); return bx.length ? `<div class="card"><h3>💰 صناديق المندوبين</h3>${table(['الصندوق', 'الرصيد', ''], bx.map(a => `<tr><td>${esc(a.name)}<br><small class="muted rep-seen" data-rep="${esc(a.repBox)}"></small></td><td class="n">${fmt(bal(a.id))} ${esc(cur())}</td><td><button class="btn pri" data-act="takeBox" data-id="${a.id}">📥 استلام</button> <a class="btn" href="#/car/${encodeURIComponent(a.repBox)}">🚚 ${carOn(a.repBox) ? 'السيارة' : 'سيارة؟'}</a></td></tr>`).join(''))}</div>` : ''; })()}
  ${posTodayCard()}
  <div class="cols2 home-cols">
    <div class="card"><div class="card-h"><h3>${ico('receipt')} آخر الفواتير${db.invoices.some(i => i.rep) ? ' (من جهازك)' : ''}</h3><a class="mini" href="#/invoices">كل الفواتير ←</a></div>${table(['الرقم', 'النوع', 'التاريخ', 'الطرف', 'الصافي', 'أُضيف إلى الحساب'],
      recent.map(i => `<tr data-act="open" data-id="${esc(i.id)}"><td>${esc(i.stockOnly?'—':i.no)}<br><small>${esc(documentSeries(i))}</small></td><td><span class="badge ${typeCls(i.type)}">${INV_TYPES[i.type]}</span></td><td class="n">${esc(i.date)}</td><td>${esc(accName(i.party) || 'نقدي')}</td><td class="n">${fmt(invTotals(i).net)} <small class="muted">${esc(docSym(i))}</small></td>${restCell(invRest(i))}</tr>`).join(''), '', 'inv-mini home-inv')}</div>
    <div class="card"><div class="card-h"><h3>${ico('alert')} مواد وصلت للحد الأدنى</h3><a class="mini" href="#/report/stock">الجرد ←</a></div>${table(['المادة', 'الكمية', 'الحد الأدنى'],
      low.map(i => `<tr><td>${esc(i.name)}</td><td class="n"><span class="badge low" dir="ltr">${fmt(st[i.id]?.qty || 0)}</span></td><td class="n">${fmt(i.minQty)}</td></tr>`).join(''))}
      ${!db.items.length ? `<p class="muted">لا توجد بيانات بعد. ابدأ بإضافة <a href="#/items">المواد</a> و<a href="#/parties">العملاء</a>.</p>` : ''}</div>
  </div>`;
  dashChart(view, D);
  onAct(view, {
    open: id => go('#/invoice/' + id), rate: () => rateDialog(),
    takeBox: id => takeFromRep(id, bal(id)),
    backup: () => backupShare(),
    sync: async () => {
      if (!window.Cloud || !Cloud.info().linked) { toast('المزامنة غير مفعّلة — فعّلها من الإعدادات', 1); return go('#/settings'); }
      await Cloud.sync(true);
      if (/^#\/?$/.test(location.hash) || location.hash === '') route();
    },
  });
  if (window.Cloud) Cloud.pill();
};
// استلام مصاري من المندوب: قيد من صندوق المندوب للصندوق الرئيسي (أو أي صندوق)
function takeFromRep(boxId, balance) {
  const box = acc(boxId); if (!box) return;
  reserveNo('entry');
  const to = cashAccounts().filter(a => !a.repBox);
  modal('📥 استلام من ' + box.name.replace('صندوق المندوب: ', 'المندوب '), fields([
    { k: 'amount', l: `المبلغ المستلم (${cur()})`, t: 'number', req: 1 },
    { k: 'to', l: 'إلى الصندوق', t: 'select', opts: accOpts(to), req: 1 },
    { k: 'date', l: 'التاريخ', t: 'date', req: 1 },
    { k: 'note', l: 'ملاحظة', full: 1 },
  ], { amount: balance > 0 ? r2(balance) : '', to: to[0]?.id, date: today() }) + `<p class="muted">رصيد صندوقه الآن: <b>${fmt(balance)} ${esc(cur())}</b></p>`, {
    saveText: 'استلام',
    onSave: d => {
      const amt = r2(num(d.amount));
      if (amt <= 0) { toast('أدخل مبلغاً صحيحاً', 1); return false; }
      if (amt > r2(balance) && !confirm(`المبلغ أكبر من رصيد صندوقه (${fmt(balance)}). متابعة؟`)) return false;
      db.entries.push({ id: uid(), ...newNo('entry'), date: d.date, desc: 'استلام من ' + box.name + (d.note ? ' — ' + d.note : ''),
        lines: [{ acc: d.to, dr: amt, cr: 0, note: '' }, { acc: box.id, dr: 0, cr: amt, note: '' }] });
      save(); toast(`✓ تم استلام ${fmt(amt)} ${cur()}`); route();
    },
  });
}
function rateDialog() {
  modal(`سعر صرف ${FX().name}`, fields([{ k: 'rate', l: `كم ${cur()} مقابل 1 ${FX().sym}؟`, t: 'number', req: 1, full: 1 }], { rate: db.settings.rate }) +
    '<p class="muted">يُستخدم كقيمة افتراضية للفواتير والسندات الجديدة بالدولار. الفواتير القديمة تحتفظ بسعرها.</p>', {
    onSave: d => { const r = num(d.rate); if (r <= 0) { toast('أدخل سعراً صحيحاً', 1); return false; } db.settings.rate = r; save(); toast('تم تحديث سعر الصرف'); route(); },
  });
}

/* ------------------------- دليل الحسابات ------------------------- */
function accountForm(a, parentId) {
  const isNew = !a, p = acc(a ? a.parent : parentId);
  const vals = a ? { ...a, group: a.group ? '1' : '0' } : { code: p ? nextCode(p) : String(children(null).length + 1), type: p?.type || 'asset', group: '0' };
  const fl = [
    { k: 'code', l: 'رمز الحساب', req: 1 },
    { k: 'name', l: 'اسم الحساب', req: 1 },
  ];
  if (!p) fl.push({ k: 'type', l: 'نوع الحساب', t: 'select', opts: Object.entries(ACC_TYPES) });
  if (!a?.sys) fl.push({ k: 'group', l: 'الصفة', t: 'select', opts: [['0', 'حساب فرعي (يقبل حركات)'], ['1', 'حساب تجميعي (رئيسي)']] });
  fl.push({ k: 'phone', l: 'الهاتف' }, { k: 'notes', l: 'ملاحظات', t: 'textarea', full: 1 });
  modal(isNew ? (p ? `حساب جديد تحت: ${p.name}` : 'حساب رئيسي جديد') : 'تعديل حساب', fields(fl, vals), {
    onSave: d => {
      d.code = d.code.trim(); d.name = d.name.trim();
      if (db.accounts.some(x => x.code === d.code && x !== a)) { toast('رمز الحساب مستخدم مسبقاً', 1); return false; }
      const grp = d.group === '1';
      if (a) {
        if (grp && !a.group && hasMoves(a.id)) { toast('لا يمكن تحويل حساب عليه حركات إلى تجميعي', 1); return false; }
        Object.assign(a, { code: d.code, name: d.name, phone: d.phone, notes: d.notes });
        if (!a.sys) a.group = grp;
        if (!p && d.type) a.type = d.type;
      } else {
        db.accounts.push({ id: uid(), code: d.code, name: d.name, type: p ? p.type : d.type, parent: p ? p.id : null, group: grp, phone: d.phone, notes: d.notes });
      }
      save(); toast('تم الحفظ'); route();
    },
  });
}
function canAddChild(a) {
  if (a.sys && !a.group) return false; // حسابات النظام الفرعية مقفلة
  if (!isGroup(a) && hasMoves(a.id)) return false;
  return true;
}
V.accounts = (id, q, view) => {
  const R = rollAll();
  const rows = treeOrder().map(({ a, d }) => {
    const b = natural(a, R[a.id]);
    return `<tr class="${isGroup(a) ? 'grp' : ''}"><td class="n">${esc(a.code)}</td>
      <td style="padding-inline-start:${10 + d * 18}px">${esc(a.name)}</td>
      <td>${ACC_TYPES[a.type]}</td>
      <td class="n">${fmt(Math.abs(b))} <small class="muted">${b ? balLabel(a, b) : ''}</small></td>
      <td class="ac"><a class="mini" href="#/report/statement?acc=${a.id}">كشف</a>${canAddChild(a) ? `<button class="mini" data-act="child" data-id="${a.id}">+ فرعي</button>` : ''}<button class="mini" data-act="edit" data-id="${a.id}">تعديل</button>${!a.sys ? `<button class="mini red" data-act="del" data-id="${a.id}">حذف</button>` : ''}</td></tr>`;
  }).join('');
  view.innerHTML = head('دليل الحسابات', `<button class="btn pri" data-act="root">+ حساب رئيسي</button>`) +
    `<div class="card">${table(['الرمز', 'اسم الحساب', 'النوع', 'الرصيد', ''], rows)}</div>`;
  onAct(view, {
    root: () => accountForm(null, null),
    child: id => accountForm(null, id),
    edit: id => accountForm(acc(id)),
    del: id => {
      const a = acc(id);
      if (children(id).length) return toast('احذف الحسابات الفرعية أولاً', 1);
      if (hasMoves(id)) return toast('لا يمكن حذف حساب عليه حركات', 1);
      if (!confirm(`حذف الحساب "${a.name}"؟`)) return;
      db.accounts = db.accounts.filter(x => x.id !== id); save(); route();
    },
  });
};

// تحت صندوق كل مندوب: «آخر شي وصل من موبايله» — إذا طوّل كتير بتعرف إنه موبايله بلا نت (اتصل فيه)
function repSeenFill() {
  const seen = window.Cloud && Cloud.repSeen ? Cloud.repSeen() : {};
  document.querySelectorAll('.rep-seen').forEach(el => {
    const t = seen[el.dataset.rep]; if (!t) { el.textContent = ''; return; }
    const m = Math.round((Date.now() - t) / 6e4), txt = m < 2 ? 'الآن' : m < 60 ? `منذ ${m} دقيقة` : m < 1440 ? `منذ ${Math.round(m / 60)} ساعة` : `منذ ${Math.round(m / 1440)} يوم`;
    el.textContent = `📶 آخر ما وصل من جهازه: ${txt}`;
    el.classList.toggle('bad', m > 6 * 60);
  });
}
