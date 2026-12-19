'use strict';
// دفتر — سيارة المندوب: البضاعة يلي معه، التحميل والتنزيل، وجرد السيارة
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

/* ------------------------- سيارة المندوب ------------------------- */
const carOn = name => { const c = name && cars()[name]; return !!(c && !c.until); };
const activeCars = () => carNames().filter(carOn);
// كمية مادة بمكان (المحل أو سيارة)
const locQty = (k, id) => { const s = engine().stock[id]; return s ? r2(s.loc[k] || 0) : 0; };
const locStock = k => db.items.map(it => ({ it, q: locQty(k, it.id) })).filter(x => x.q !== 0).sort((a, b) => byCode(a.it, b.it));
const decName = id => { try { return decodeURIComponent(id || ''); } catch (e) { return ''; } };
const carHref = name => '#/car/' + encodeURIComponent(name);
const repNames = () => [...new Set(db.accounts.filter(a => a.repBox).map(a => a.repBox).concat(carNames()))];

V.car = (id, q, view) => {
  const seller = isSeller();
  const name = seller ? myRep() : decName(id);
  if (!name) {
    const reps = repNames();
    view.innerHTML = head('🚚 سيارات المندوبين', '<a class="btn" href="#/">رجوع</a>') + (reps.length
      ? `<div class="card">${table(['المندوب', 'السيارة', ''], reps.map(n => `<tr><td>${esc(n)}</td><td>${carOn(n) ? '✅ مفعّلة' : '<span class="muted">متوقفة</span>'}</td><td><a class="btn" href="${carHref(n)}">فتح</a></td></tr>`).join(''))}</div>`
      : '<div class="card"><p class="muted">لا يوجد مندوبون بعد. فعّل جهاز المندوب من الإعدادات ← باركود نقطة البيع.</p></div>');
    return;
  }
  const k = carKey(name), c = cars()[name] || {};
  if (!carOn(name)) {
    view.innerHTML = head(`🚚 سيارة ${esc(name)}`, seller ? '<a class="btn" href="#/">رجوع</a>' : '<a class="btn" href="#/car">رجوع</a>') + (seller
      ? '<div class="card"><p class="muted">لا توجد بضاعة مسجّلة معك. إذا أصبحت تحمل بضاعة في السيارة، يفعّلها المدير من جهازه.</p></div>'
      : `<div class="card"><p>إذا كان المندوب <b>${esc(name)}</b> يأخذ بضاعة معه في السيارة، فعّل السيارة:</p>
        <ul class="muted"><li>تحمّله بضاعة من المحل (⬆️ تحميل) — فتنقص من المحل.</li><li>فواتيره من الآن فصاعداً تنقص من بضاعة سيارته، وفواتيرك من المحل.</li>
        <li>يرى «بضاعتي» على جهازه، ويُنبَّه إذا باع أكثر مما معه.</li><li>آخر النهار: ⬇️ تنزيل إلى المحل، أو 📋 جرد السيارة.</li></ul>
        <p class="muted">لا تتغيّر الحسابات والأرباح — لكن يصبح البرنامج يعرف مكان البضاعة.</p>
        <button class="btn pri" data-act="on">🚚 تفعيل سيارة ${esc(name)}</button></div>`);
    onAct(view, { on: () => { db.settings.cars = { ...cars(), [name]: { since: Date.now() } }; save(); toast('✓ فُعّلت السيارة — حمّلها بضاعة'); route(); } });
    return;
  }
  const rows = locStock(k);
  const tv = rows.reduce((t, x) => t + x.q * num(x.it.sellPrice), 0);
  const trs = (db.transfers || []).filter(t => t.from === k || t.to === k).sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 30);
  const go2 = (f, t, extra = '') => `#/transfer/new?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}${extra}`;
  view.innerHTML = head(seller ? '🚚 بضاعتي في السيارة' : `🚚 سيارة ${esc(name)}`, `<a class="btn" href="${seller ? '#/' : '#/car'}">رجوع</a>`) +
    (seller ? '' : `<div class="quick car-acts">
      <a class="q" href="${go2(SHOP, k)}"><i>⬆️</i>تحميل من المحل</a>
      <a class="q" href="${go2(k, SHOP, '&all=1')}"><i>⬇️</i>تنزيل إلى المحل</a>
      <a class="q" href="#/carcount/${encodeURIComponent(name)}"><i>📋</i>جرد السيارة</a></div>`) +
    `<div class="card"><h3>📦 البضاعة التي ${seller ? 'معك' : 'معه'} الآن</h3>${table(['المادة', 'الكمية', 'بسعر المبيع'], rows.map(x =>
      `<tr><td>${esc(x.it.name)}</td><td class="n ${x.q < 0 ? 'neg' : ''}">${fmt(x.q)}</td><td class="n">${fmt(x.q * num(x.it.sellPrice))}</td></tr>`).join(''),
      rows.length ? `<tr><td colspan="2">الإجمالي</td><td class="n">${fmt(tv)} ${esc(cur())}</td></tr>` : '')}
      ${rows.some(x => x.q < 0) ? `<p class="bad">⚠️ الكمية بالسالب = بيع أكثر مما حُمّل في السيارة. ${seller ? 'أبلغ المدير.' : 'حمّل الناقص، أو أجرِ جرداً.'}</p>` : ''}</div>` +
    (seller ? '' : `<div class="card"><h3>⚙️ إعدادات السيارة</h3>
      ${field({ k: 'block', l: `إذا حاول ${name} بيع أكثر مما معه`, t: 'select', opts: [['', '⚠️ نبّهه فقط (ويمكنه المتابعة)'], ['1', '🚫 امنعه']] }, c.block || '')}
      <p style="margin-top:10px"><button class="btn red" data-act="off">إيقاف السيارة</button></p></div>`) +
    `<div class="card"><h3>🔁 آخر حركات السيارة</h3>${table(['التاريخ', 'الحركة', 'المواد'], trs.map(t =>
      `<tr${seller ? '' : ` data-act="tr" data-id="${esc(t.id)}" style="cursor:pointer"`}><td class="n">${esc(t.date)}</td><td>${t.to === k ? '⬆️ ' : '⬇️ '}${esc(locName(t.from))} ← ${esc(locName(t.to))} <small class="muted">رقم ${esc(t.no)}</small></td><td class="n">${fmt(t.lines.reduce((s, l) => s + num(l.qty), 0))} قطعة</td></tr>`).join(''))}</div>`;
  const bs = $('[name=block]', view);
  if (bs) bs.onchange = () => { db.settings.cars = { ...cars(), [name]: { ...cars()[name], block: bs.value } }; save(); toast('✓ تم الحفظ'); };
  onAct(view, {
    tr: tid => go('#/transfer/' + tid),
    off: () => {
      if (locStock(k).some(x => x.q > 0)) return toast('لا تزال هناك بضاعة في السيارة — نزّلها إلى المحل (⬇️) أو أجرِ جرداً أولاً', 1);
      if (!confirm(`إيقاف سيارة ${name}؟ ستعود فواتيره من الآن فصاعداً للخصم من المحل.`)) return;
      db.settings.cars = { ...cars(), [name]: { ...cars()[name], until: Date.now() } }; save(); toast('أُوقفت السيارة'); route();
    },
  });
};

/* ---- نقل بضاعة: المحل ↔ السيارة (المدير بس) ---- */
V.transfer = (id, q, view) => {
  const orig = id && id !== 'new' ? (db.transfers || []).find(t => t.id === id) : null;
  if (id && id !== 'new' && !orig) { view.innerHTML = head('نقل بضاعة', '<a class="btn" href="#/car">رجوع</a>') + '<p class="muted">النقل غير موجود.</p>'; return; }
  const places = [SHOP, ...activeCars().map(carKey)];
  const t = orig ? JSON.parse(JSON.stringify(orig)) : { date: today(), from: q.from || SHOP, to: q.to || (places[1] || SHOP), lines: [], note: '' };
  [t.from, t.to].forEach(x => { if (x !== LOSS && !places.includes(x)) places.push(x); });
  if (!orig && q.all === '1') t.lines = locStock(t.from).filter(x => x.q > 0).map(x => ({ item: x.it.id, qty: x.q }));
  const items = [...db.items].sort(byCode), label = it => (it.code ? it.code + ' - ' : '') + it.name;
  const back = () => { const c = [t.from, t.to].find(x => String(x).startsWith('car:')); return c ? carHref(c.slice(4)) : '#/car'; };
  view.innerHTML = head(orig ? `نقل بضاعة رقم ${esc(orig.no)}` : 'نقل بضاعة', `${orig ? '<button class="btn red" data-act="del">حذف</button>' : ''}<a class="btn" href="${back()}">رجوع</a>`) + `
  <form class="card" id="trF" novalidate>
    <div class="grid2">
      ${field({ k: 'from', l: 'من', t: 'select', opts: places.map(p => [p, locName(p)]) }, t.from)}
      ${field({ k: 'to', l: 'إلى', t: 'select', opts: [...places, ...(t.to === LOSS ? [LOSS] : [])].map(p => [p, locName(p)]) }, t.to)}
      ${field({ k: 'date', l: 'التاريخ', t: 'date', req: 1 }, t.date)}
      ${field({ k: 'note', l: 'ملاحظة' }, t.note)}
    </div>
    <label class="fld full" style="margin-top:10px"><span>➕ أضف مادة</span><input id="trAdd" list="trItems" placeholder="🔍 اكتب اسم المادة أو رمزها" autocomplete="off"></label>
    <datalist id="trItems">${items.map(it => `<option value="${esc(label(it))}">`).join('')}</datalist>
    <div id="trLines"></div>
    <div class="form-actions"><button class="btn pri">💾 حفظ النقل</button></div>
  </form>`;
  const f = $('#trF', view), box = $('#trLines', view), add = $('#trAdd', view);
  const draw = () => {
    const from = f.from.value;
    box.innerHTML = t.lines.length ? table(['المادة', `بـ${esc(locName(from))}`, 'الكمية', ''], t.lines.map((l, i) => {
      const it = db.items.find(x => x.id === l.item) || { name: '(مادة محذوفة)' };
      const av = r2(locQty(from, l.item) + (orig && orig.from === from ? orig.lines.filter(o => o.item === l.item).reduce((s, o) => s + num(o.qty), 0) : 0));
      return `<tr><td>${esc(it.name)}</td><td class="n ${av < num(l.qty) ? 'bad' : ''}">${fmt(av)}</td><td><input class="tr-q" data-i="${i}" type="number" step="any" inputmode="decimal" value="${esc(l.qty)}" style="width:90px"></td><td><button type="button" class="mini red" data-act="rm" data-id="${i}">✕</button></td></tr>`;
    }).join('')) : '<p class="muted" style="text-align:center">أضف المواد التي تريد نقلها ⬆️</p>';
  };
  draw();
  f.from.onchange = draw;
  box.oninput = e => { const x = e.target.closest('.tr-q'); if (x) t.lines[+x.dataset.i].qty = num(x.value); };
  add.onchange = () => {
    const it = items.find(x => label(x) === add.value.trim()) || items.find(x => x.name === add.value.trim() || String(x.code) === add.value.trim());
    if (!it) return toast('لم يُعثر على هذه المادة — اخترها من القائمة', 1);
    let i = t.lines.findIndex(l => l.item === it.id);
    if (i < 0) { t.lines.push({ item: it.id, qty: 1 }); i = t.lines.length - 1; }
    add.value = ''; draw();
    const inp = $(`.tr-q[data-i="${i}"]`, box); if (inp) { inp.focus(); inp.select(); }
  };
  f.onsubmit = e => {
    e.preventDefault();
    const from = f.from.value, to = f.to.value;
    if (from === to) return toast('«من» و«إلى» المكان نفسه', 1);
    if (!f.date.value) return toast('أدخل التاريخ', 1);
    const lines = t.lines.filter(l => l.item && num(l.qty) > 0).map(l => ({ item: l.item, qty: num(l.qty) }));
    if (!lines.length) return toast('أضف مادة واحدة على الأقل', 1);
    const short = lines.map(l => {
      const av = r2(locQty(from, l.item) + (orig && orig.from === from ? orig.lines.filter(o => o.item === l.item).reduce((s, o) => s + num(o.qty), 0) : 0));
      return { l, av };
    }).filter(x => x.l.qty > x.av + 1e-9);
    if (short.length && !confirm(`⚠️ هذه الكميات أكثر من الموجود في ${locName(from)}:\n${short.map(x => `• ${(db.items.find(i => i.id === x.l.item) || {}).name}: ${fmt(x.l.qty)} — الموجود ${fmt(x.av)}`).join('\n')}\n\nهل تريد المتابعة؟`)) return;
    const out = { ...(orig || {}), date: f.date.value, from, to, lines, note: f.note.value.trim() };
    if (orig) { const ix = db.transfers.findIndex(x => x.id === orig.id); db.transfers[ix] = out; }
    else { out.id = uid(); Object.assign(out, newNo('transfer')); out.created = Date.now(); db.transfers.push(out); }
    save(); toast(`✓ حُفظ النقل: ${locName(from)} ← ${locName(to)}`); t.from = from; t.to = to; go(back());
  };
  onAct(view, {
    rm: i => { t.lines.splice(+i, 1); draw(); },
    del: () => { if (!confirm('حذف هذا النقل؟')) return; db.transfers = db.transfers.filter(x => x.id !== orig.id); save(); toast('تم الحذف'); go(back()); },
  });
  if (!orig) reserveNo('transfer');
};

/* ---- جرد السيارة: المندوب بيعدّ اللي معه، والبرنامج بيقارن ---- */
V.carcount = (id, q, view) => {
  const name = decName(id), k = carKey(name);
  if (!carOn(name)) { go(carHref(name)); return; }
  const exp = locStock(k);
  const items = [...db.items].sort(byCode), label = it => (it.code ? it.code + ' - ' : '') + it.name;
  const rows = exp.map(x => ({ it: x.it, exp: x.q, cnt: '' }));
  view.innerHTML = head(`📋 جرد سيارة ${esc(name)}`, `<a class="btn" href="${carHref(name)}">رجوع</a>`) + `
    <div class="card"><p class="muted">عُدّ البضاعة التي في السيارة واكتب العدد بجانب كل مادة (اكتب 0 إذا لم توجد). إذا وجدت مادة ليست في القائمة فأضفها من الأسفل.</p>
    <div id="ccRows"></div>
    <label class="fld full" style="margin-top:10px"><span>➕ مادة وجدتها في السيارة وليست في القائمة</span><input id="ccAdd" list="ccItems" placeholder="🔍 اسم المادة" autocomplete="off"></label>
    <datalist id="ccItems">${items.map(it => `<option value="${esc(label(it))}">`).join('')}</datalist>
    <div class="form-actions"><button class="btn" data-act="fill">تعبئة بالمفترض</button><button class="btn pri" data-act="calc">احسب الفرق</button></div></div>
    <div id="ccRes"></div>`;
  const box = $('#ccRows', view), res = $('#ccRes', view);
  const draw = () => {
    box.innerHTML = rows.length ? table(['المادة', 'المفترض', 'العدّ'], rows.map((r, i) => `<tr><td>${esc(r.it.name)}</td><td class="n">${fmt(r.exp)}</td><td><input class="cc-q" data-i="${i}" type="number" step="any" inputmode="decimal" value="${esc(r.cnt)}" style="width:90px"></td></tr>`).join(''))
      : '<p class="muted">لا توجد بضاعة مسجّلة في السيارة.</p>';
  };
  draw();
  box.oninput = e => { const x = e.target.closest('.cc-q'); if (x) { rows[+x.dataset.i].cnt = x.value; res.innerHTML = ''; } };
  $('#ccAdd', view).onchange = e => {
    const v = e.target.value.trim(), it = items.find(x => label(x) === v) || items.find(x => x.name === v);
    if (!it) return toast('لم يُعثر على هذه المادة — اخترها من القائمة', 1);
    if (!rows.some(r => r.it.id === it.id)) rows.push({ it, exp: locQty(k, it.id), cnt: '' });
    e.target.value = ''; draw();
  };
  let diff = null;
  onAct(view, {
    fill: () => { rows.forEach(r => { if (r.cnt === '') r.cnt = String(Math.max(0, r.exp)); }); draw(); res.innerHTML = ''; },
    calc: () => {
      if (rows.some(r => String(r.cnt).trim() === '')) return toast('اكتب العدّ لكل المواد (0 إذا لم توجد)', 1);
      const short = [], extra = [];
      rows.forEach(r => { const d = r2(r.exp - num(r.cnt)); if (d > 0) short.push({ it: r.it, q: d }); else if (d < 0) extra.push({ it: r.it, q: -d }); });
      diff = { short, extra };
      const sv = short.reduce((t, x) => t + x.q * num(x.it.sellPrice), 0);
      const st = engine().stock, sc = short.reduce((t, x) => t + x.q * ((st[x.it.id] || {}).avg || 0), 0);
      res.innerHTML = `<div class="card"><h3>${short.length || extra.length ? '📊 الفرق' : '✅ لا يوجد فرق — كل شيء مطابق'}</h3>
        ${short.length ? `<h4 class="bad">🔻 نقص</h4>${table(['المادة', 'الكمية', 'بسعر المبيع'], short.map(x => `<tr><td>${esc(x.it.name)}</td><td class="n">${fmt(x.q)}</td><td class="n">${fmt(x.q * num(x.it.sellPrice))}</td></tr>`).join(''), `<tr><td colspan="2">الإجمالي</td><td class="n">${fmt(sv)}</td></tr>`)}
          <label class="cc-opt"><input type="radio" name="sh" value="rep" checked><span>💰 <b>على المندوب:</b> تُنشأ فاتورة مبيع بمبلغ ${fmt(sv)} ${esc(cur())} على صندوقه (يجب أن يدفعها)</span></label>
          <label class="cc-opt"><input type="radio" name="sh" value="loss"><span>📉 <b>خسارة:</b> تُخصم من المخزون بالكلفة (${fmt(sc)} ${esc(cur())}) وتُحسب مصروفاً</span></label>` : ''}
        ${extra.length ? `<h4>🔺 زيادة</h4>${table(['المادة', 'الكمية'], extra.map(x => `<tr><td>${esc(x.it.name)}</td><td class="n">${fmt(x.q)}</td></tr>`).join(''))}
          <p class="muted">تُسجَّل الزيادة كأنها حُمّلت من المحل (أي نقصت من المحل).</p>` : ''}
        <label class="cc-opt"><input type="checkbox" name="unload"><span>⬇️ وبعد الجرد نزّل كل البضاعة التي في السيارة إلى المحل (آخر النهار)</span></label>
        <div class="form-actions"><button class="btn pri" data-act="apply">✓ اعتماد الجرد</button></div></div>`;
    },
    apply: () => {
      if (!diff) return;
      const sh = ($('[name=sh]:checked', view) || {}).value || 'rep', unload = !!($('[name=unload]', view) || {}).checked;
      let n = 0, made = [];
      const stamp = () => Date.now() + (n++);
      const tr = (from, to, lines, note) => { const o = { id: uid(), ...newNo('transfer'), date: today(), created: stamp(), from, to, lines, note }; db.transfers.push(o); made.push(o); };
      const L = arr => arr.map(x => ({ item: x.it.id, qty: x.q }));
      if (diff.extra.length) tr(SHOP, k, L(diff.extra), 'زيادة في جرد السيارة');
      if (diff.short.length) {
        if (sh === 'loss') tr(k, LOSS, L(diff.short), 'نقص في جرد السيارة');
        else {
          ensureRepBox(name);
          const box = db.accounts.find(a => a.repBox === name), wk = ensureWalkin();
          const st = engine().stock;
          const inv = { id: uid(), type: 'sale', date: today(), pay: 'cash', cashAcc: box ? box.id : 'cash', party: wk ? wk.id : '', cur: 'base', rate: '', discount: 0, addition: 0,
            lines: diff.short.map(x => ({ item: x.it.id, qty: x.q, price: num(x.it.sellPrice) || r2((st[x.it.id] || {}).avg || 0) })), note: 'نقص في جرد السيارة', rep: name };
          Object.assign(inv, newNo('sale@' + name)); inv.created = stamp(); db.invoices.push(inv);
        }
      }
      if (unload) {
        const left = rows.map(r => ({ it: r.it, q: r2(num(r.cnt)) })).filter(x => x.q > 0);
        if (left.length) tr(k, SHOP, L(left), 'تنزيل بعد الجرد');
      }
      save();
      toast(diff.short.length || diff.extra.length ? '✓ اعتُمد الجرد' + (diff.short.length && sh === 'rep' ? ' — أُنشئت فاتورة النقص على صندوق المندوب' : '') : '✓ الجرد مطابق' + (unload ? ' ونُزّلت البضاعة' : ''));
      go(carHref(name));
    },
  });
};
