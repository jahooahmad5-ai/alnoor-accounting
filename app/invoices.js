'use strict';
// دفتر — الفواتير
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- الفواتير ------------------------- */
V.invoices = (id, q, view) => {
  const t = isSeller() ? 'sale' : (q.t || 'all');
  // فلتر حسب المندوب: الكل / فواتيري / مندوب فلان
  const reps = [...new Set(db.invoices.map(i => i.rep).filter(Boolean))];
  const rf = isSeller() ? myRep() : (q.rep || '');
  // فلتر طريقة الدفع: نقدي / آجل (من «فواتير البيع النقدي والآجل» بالقائمة)
  const pf = q.pay === 'cash' || q.pay === 'credit' ? q.pay : '';
  const list = db.invoices.filter(i => (t === 'all' || i.type === t) && (!pf || (pf === 'cash') === (i.pay === 'cash')) && (isSeller() ? i.rep === rf : !rf ? true : rf === '-' ? !i.rep : i.rep === rf)).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  let tot = 0, totR = 0;
  const rows = list.map(i => {
    const n = invTotals(i).net, rs = invRest(i); tot += n * docRate(i); totR += rs;
    return `<tr data-act="open" data-id="${esc(i.id)}" data-name="${esc([i.no, documentDisplayNo(i), documentSeries(i), documentRef(i), ...documentNumberHistory(i), accName(i.party)].join(' '))}"><td class="n">${esc(i.stockOnly?'—':i.no)}<br><small>${esc(documentSeries(i))}</small><small class="m-date">${esc(i.date.slice(5))}</small></td><td><span class="badge ${typeCls(i.type)}">${INV_TYPES[i.type] || ''}</span></td><td class="n">${esc(i.date)}</td>
      <td>${esc(accName(i.party) || '—')}${waBadge(i)}${i.rep && !isSeller() ? `<br><small class="badge rep">مندوب: ${esc(i.rep)}</small>` : ''}</td><td>${i.pay === 'cash' ? 'نقدي' : 'آجل'}</td><td class="n">${fmt(n)} <small class="muted">${esc(docSym(i))}</small></td>${restCell(rs)}</tr>`;
  }).join('');
  const pq = pf ? '&pay=' + pf : '';
  const tab = (k, l) => `<a href="#/invoices?t=${k}${rf ? '&rep=' + encodeURIComponent(rf) : ''}${pq}" class="${t === k ? 'on' : ''}">${l}</a>`;
  const rtab = (k, l) => `<a href="#/invoices?t=${t}${k ? '&rep=' + encodeURIComponent(k) : ''}${pq}" class="${rf === k ? 'on' : ''}">${l}</a>`;
  const ptab = (k, l) => `<a href="#/invoices?t=${t}${rf ? '&rep=' + encodeURIComponent(rf) : ''}${k ? '&pay=' + k : ''}" class="${pf === k ? 'on' : ''}">${l}</a>`;
  const repTabs = !isSeller() && reps.length ? `<div class="tabs rep-tabs">${rtab('', 'كل الفواتير')}${rtab('-', 'فواتيري')}${reps.map(r => rtab(r, '🧑‍💼 مندوب: ' + esc(r))).join('')}</div>` : '';
  view.innerHTML = head((isSeller() ? `فواتيري — مندوب: ${esc(myRep())}` : 'الفواتير') + (pf ? ` <small>— ${pf === 'cash' ? 'البيع النقدي' : 'البيع الآجل'}</small>` : ''), Object.entries(INV_TYPES).map(([k, l]) => `<a class="btn ${k === 'sale' ? 'pri' : ''}" href="#/invoice/new?type=${k}">+ ${l}</a>`).join('')) + `
    ${repTabs}<div class="tabs">${tab('all', 'الكل')}${Object.entries(INV_TYPES).map(([k, l]) => tab(k, l)).join('')}</div>
    <div class="tabs pay-tabs">${ptab('', 'نقدي وآجل')}${ptab('cash', 'نقدي')}${ptab('credit', 'آجل')}</div>
    <div class="card"><input class="search" id="q" placeholder="🔎 بحث برقم الفاتورة أو الاسم" style="margin-bottom:10px">
    ${table(['الرقم', 'النوع', 'التاريخ', 'الطرف', 'الدفع', 'الصافي', 'أُضيف إلى الحساب'], rows, t !== 'all' ? `<tr><td></td><td></td><td></td><td>المجموع (بـ ${esc(cur())})</td><td></td><td class="n">${fmt(tot)}</td><td class="n">${fmt(r2(totR))}</td></tr>` : '', 'inv-mini list-inv')}</div>`;
  $('#q', view).oninput = e => { const s = e.target.value.trim(); $$('tbody tr[data-name]', view).forEach(tr => (tr.style.display = tr.dataset.name.includes(s) ? '' : 'none')); };
  onAct(view, { open: id => go('#/invoice/' + id) });
};

function invoiceHtml(inv) {
  const t = invTotals(inv), sideSale = ['sale', 'saleReturn'].includes(inv.type), sym = docSym(inv);
  const hasCp = db.settings.receiptCp !== '0';
  const rows = inv.lines.map((l, i) => {
    const it = db.items.find(x => x.id === l.item) || {}, cp = num(l.cp) || num(it.consumerPrice);
    return `<tr><td>${i + 1}</td><td>${esc(lineName(l, it))}</td><td>${esc(it.unit || '')}</td><td>${fmt(l.qty)}</td><td>${fmt(l.price)}</td>${hasCp ? `<td>${cp ? fmt(cp) : ''}</td>` : ''}<td>${fmt(num(l.qty) * num(l.price))}</td></tr>`;
  }).join('');
  const cs = hasCp ? 6 : 5;
  return `<h3 class="ptitle">${INV_TYPES[inv.type]} رقم ${esc(documentDisplayNo(inv))}</h3>
    ${documentRef(inv) ? `<p class="muted">المرجع الثابت: <span dir="ltr">${esc(documentRef(inv))}</span>${documentNumberHistory(inv).length ? ` — الأرقام السابقة: ${esc(documentNumberHistory(inv).join("، "))}` : ""}</p>` : ""}
    <div class="pmeta"><span>التاريخ: ${esc(inv.date)}</span><span>${sideSale ? 'العميل' : 'المورد'}: ${esc(accName(inv.party) || 'نقدي')}</span><span>الدفع: ${inv.pay === 'cash' ? 'نقدي' : 'آجل'}</span><span>العملة: ${esc(docCurName(inv))}${inv.cur === 'fx' ? ` — سعر الصرف: ${fmt(inv.rate)}` : ''}</span></div>
    <table><thead><tr><th>#</th><th>المادة</th><th>الوحدة</th><th>الكمية</th><th>السعر</th>${hasCp ? '<th>سعر المستهلك</th>' : ''}<th>الإجمالي</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td colspan="${cs}">الإجمالي</td><td>${fmt(t.gross)}</td></tr>${t.disc ? `<tr><td colspan="${cs}">الحسم</td><td>${fmt(t.disc)}${oldOn() ? `<br><small>بالقديم ${oldAmt(t.disc * docRate(inv))}</small>` : ''}</td></tr>` : ''}${t.add ? `<tr><td colspan="${cs}">إضافة${inv.addNote ? ' — ' + esc(inv.addNote) : ''}</td><td>${fmt(t.add)}</td></tr>` : ''}<tr><td colspan="${cs}">الصافي (${esc(sym)})</td><td>${fmt(t.net)}</td></tr>
    ${inv.cur === 'fx' ? `<tr><td colspan="${cs}">المعادل بـ ${esc(db.settings.currencyName)}</td><td>${fmt(t.net * num(inv.rate))}</td></tr>` : ''}
    ${oldOn() ? `<tr><td colspan="${cs}">الصافي بالعملة القديمة</td><td>${oldAmt(t.net * docRate(inv))}</td></tr>` : ''}</tfoot></table>
    <div class="words">${esc(moneyWords(t.net, inv))}</div>
    ${inv.note ? `<p>ملاحظات: ${esc(inv.note)}</p>` : ''}<div class="psign"><span>توقيع المستلم</span><span>توقيع المحاسب</span></div>`;
}

/* تكبير وتصغير صورة المراجعة: أزرار، شريط، وإصبعين (أو Ctrl + عجلة الماوس) */
function revZoom(d) {
  const wrap = $('.rev-wrap', d), img = $('.rev-img', d), rng = $('.rev-zoom input', d), pct = $('.rev-pct', d);
  let z = 100;
  const set = (nz, cx, cy) => {
    nz = Math.round(Math.min(400, Math.max(50, nz)));
    const r = wrap.getBoundingClientRect();
    // منحافظ عالنقطة يلي تحت الإصبعين بنفس مكانها
    const px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
    const fx = (wrap.scrollLeft + px) / (wrap.scrollWidth || 1), fy = (wrap.scrollTop + py) / (wrap.scrollHeight || 1);
    z = nz; img.style.width = z + '%'; rng.value = z; pct.textContent = z + '%';
    wrap.scrollLeft = fx * wrap.scrollWidth - px; wrap.scrollTop = fy * wrap.scrollHeight - py;
  };
  $$('[data-z]', d).forEach(b => (b.onclick = () => set(b.dataset.z === 'in' ? z + 25 : b.dataset.z === 'out' ? z - 25 : 100)));
  rng.oninput = () => set(+rng.value);
  const pts = new Map(); let start = null;
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const mid = () => { const [a, b] = [...pts.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
  wrap.addEventListener('pointerdown', e => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) start = { d: dist(), z }; });
  wrap.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && start) { e.preventDefault(); const [cx, cy] = mid(); set(start.z * dist() / start.d, cx, cy); }
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) start = null; };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => wrap.addEventListener(t, up));
  wrap.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); set(z * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX, e.clientY); }, { passive: false });
  // كبستين ورا بعض: بتكبّر للضعف أو بترجع
  img.ondblclick = e => set(z > 100 ? 100 : 200, e.clientX, e.clientY);
}

/* تطبيع النص العربي للبحث: أ إ آ ← ا، ة ← ه، ى ← ي، وإزالة التشكيل */
const normAr = s => String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[٠-٩]/g, d => AR_DIG.indexOf(d)).trim();
const canVoice = () => 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;

// شاشة البيع العريضة (كمبيوتر وتابلت بالعرض، 1024 بكسل وأكثر): مستمع واحد لتغيير حجم الشاشة ومستمع واحد للكيبورد،
// بيشغّلوا دوال الفاتورة المفتوحة هلق بس (ما بيتراكموا مع كل فاتورة بتنفتح)
const INV_MQ = window.matchMedia('(min-width:1024px)');
let invMqFn = null, invKeyFn = null;
{
  const onMq = () => { if (invMqFn) invMqFn(); };
  if (INV_MQ.addEventListener) INV_MQ.addEventListener('change', onMq); else if (INV_MQ.addListener) INV_MQ.addListener(onMq);
  document.addEventListener('keydown', e => { if (invKeyFn) invKeyFn(e); });
}
// Compare the financial form's original local snapshot before mutating live records.
// A manual pull can update the live object while a form remains open.
function financialEditSnapshot(kind,id) {
  const d=db[kind].find(x=>x.id===id);
  if(!d) return null;
  const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
  const value=kind==='invoices'?{document:d,vouchers:db.vouchers.filter(x=>x.inv===id).slice().sort((a,b)=>a.id.localeCompare(b.id))}:d;
  return JSON.stringify(canonical(value));
}
function financialEditCurrent(kind,id,baseline) {
  if(baseline!==null && baseline===financialEditSnapshot(kind,id)) return true;
  toast('⚠️ تغيّر المستند أو حُذف من جهاز آخر. لم تُحفظ التعديلات. احتفظ بنسخة من مسودتك قبل إعادة فتح المستند.',1);
  return false;
}

V.invoice = (id, q, view) => {
  const orig = id === 'new' ? null : db.invoices.find(x => x.id === id);
  if (id !== 'new' && !orig) return go('#/invoices');
  const editBaseline=orig?financialEditSnapshot('invoices',id):null;
  const inv = orig ? clone(orig) : { id: null, type: INV_TYPES[q.type] ? q.type : 'sale', date: today(), pay: 'cash', cashAcc: isSeller() ? (myBox()?.id || '') : (cashAccounts()[0]?.id || ''), party: '', cur: 'base', rate: db.settings.rate || '', lines: [], discount: 0, note: '' };
  const postingEnabled = !isSeller() && db.settings.freezeNewCosts === '1';
  const returnLink = !isSeller() && ['saleReturn','purchaseReturn'].includes(inv.type) && (postingEnabled || !!orig?.returnOf);
  const originalSales = () => db.invoices.filter(d=>d.type===(inv.type==='purchaseReturn'?'purchase':'sale') && d.id!==inv.id).slice().sort((a,b)=>b.date.localeCompare(a.date)||num(b.created)-num(a.created));
  const returnOptions = () => [['','— مرتجع غير مربوط (الطريقة السابقة) —'],...originalSales().map(d=>[d.id,'رقم '+documentDisplayNo(d)+' — '+d.date+' — '+(accName(d.party)||'نقدي')])];
  // مسودة الفاتورة الجديدة: بتنحفظ أول بأول حتى ما يضيع شي إذا انسكّر البرنامج أو عمل تحديث
  // الفاتورة الجديدة إلها مسودة، والفاتورة المحفوظة إلها مسودة تعديلات لحالها
  const DRAFT = orig ? 'daftar_draft_edit_' + orig.id : 'daftar_draft_' + inv.type;
  // لمعرفة إذا في تغييرات على الفاتورة المحفوظة لسا ما انحفظت (كل خانة بتأثر عالحساب: الصندوق، العملة وسعر الصرف كمان)
  const sigOf = (lines, f) => JSON.stringify([lines.map(l => [l.item, num(l.qty), num(l.price), num(l.cp), l.vn || '']).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    f.date, f.pay, f.party || '', num(f.discount), num(f.addition), String(f.note || ''), f.pay === 'credit' ? num(f.payment) : 0,
    f.pay === 'cash' ? f.cashAcc || '' : '', f.cur || 'base', f.cur === 'fx' ? num(f.rate) : 0, String(f.addNote || '').trim()]);
  const baseSig = orig ? sigOf(orig.lines, { ...orig, payment: db.vouchers.filter(v => v.inv === orig.id).reduce((x, v) => x + num(v.amount), 0) }) : '';
  let draftPay = 0, restored = false;
  {
    try {
      // فاتورة جديدة: دايماً بتفتح فاضية. المسودة بترجع بس إذا البرنامج رجع حمّل وهو على نفس الفاتورة (تحديث أو انسكّر غصب عنك)
      if (!orig && booted) localStorage.removeItem(DRAFT);
      let d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
      // مسودة الفاتورة الجديدة بتنتسى بعد 3 ساعات (ما بتضل تطلع كل ما تفتح فاتورة)
      if (d && !orig && !(Date.now() - num(d.at) < 3 * 3600e3)) { localStorage.removeItem(DRAFT); d = null; }
      // مسودة تعديلات على فاتورة محفوظة: إذا الفاتورة انعدّلت بعدها (من جهاز تاني) المسودة قديمة — ما منرجّعها فوق التعديل الجديد
      if (d && orig && (d.base !== baseSig || (d.editBaseline && d.editBaseline!==editBaseline))) {
        // Preserve the draft before starting a new editing session; never apply it to a new base.
        const archive=DRAFT+'_conflict_'+Date.now();
        localStorage.setItem(archive, JSON.stringify(d));
        localStorage.removeItem(DRAFT); d = null;
        setTimeout(() => {
          toast('⚠️ عُدّلت الفاتورة من جهاز آخر — حُفظت مسودتك القديمة في ملف إنقاذ',1);
          const raw=localStorage.getItem(archive);
          if(!raw) return;
          const btn=document.createElement('button');btn.type='button';btn.className='btn';btn.textContent='تنزيل مسودة الفاتورة المتعارضة';
          btn.onclick=()=>{const u=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='alnoor-invoice-conflict-'+id+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);};
          if(view.isConnected) view.prepend(btn);
        },300);
      }
      if (d && Array.isArray(d.lines) && d.lines.length) {
        Object.assign(inv, d.inv, { lines: d.lines.filter(l => db.items.some(x => x.id === l.item)) });
        draftPay = num(d.payment); restored = orig ? true : inv.lines.length > 0;
      }
    } catch (e) { /* */ }
  }
  const dropDraft = () => { try { localStorage.removeItem(DRAFT); } catch (e) { /* */ } };
  // «🛒 شراء المواد السالبة»: فاتورة شراء جاهزة بكل مادة كميتها تحت الصفر (بسعر الشراء)،
  // بتاريخ أول مبيع إلها وقبل كل فواتير هداك اليوم — هيك كلفة المبيعات بتنحسب صح وبيطلع الربح الحقيقي
  let negN = 0;
  if (!orig && q.neg && inv.type === 'purchase') {
    const ng = negItems();
    if (ng.length) {
      inv.lines = ng.map(x => ({ item: x.it.id, qty: x.qty, price: x.price, cp: x.it.consumerPrice ? num(x.it.consumerPrice) : '' }));
      inv.date = ng.reduce((m, x) => (x.first && x.first < m ? x.first : m), inv.date);
      inv.early = true; inv.note = 'شراء المواد السالبة'; negN = ng.length; restored = false;
    }
  }
  // منحجز رقم الفاتورة (ورقم سند الدفعة) من السيرفر من هلق، حتى الحفظ يكون فوري
  if (!orig) { const sfx = isSeller() ? '@' + myRep() : ''; reserveNo(inv.type + sfx); reserveNo((['sale', 'purchaseReturn'].includes(inv.type) ? 'receipt' : 'payment') + sfx); }
  inv.lines = inv.lines.filter(l => l.item);
  if (!inv.cur) inv.cur = 'base';
  if (!inv.rate) inv.rate = db.settings.rate || '';
  const sideSale = ['sale', 'saleReturn'].includes(inv.type);
  const wk = sideSale ? ensureWalkin() : null;
  const parties = sideSale ? [...(wk ? [wk] : []), ...customers().filter(a => a !== wk)] : suppliers();
  setTimeout(() => { const ps = $('[name=party]', view); if (ps) ps.dataset.kind = sideSale ? 'customers' : 'suppliers'; });
  const st = engine().stock;
  const items = [...db.items].sort(byCode);
  const itemById = id => items.find(x => x.id === id);
  // المكان يلي بتطلع منه البضاعة: سيارة المندوب (إذا مشغّلة) أو المحل
  const invLoc = locOf({ type: inv.type, rep: inv.rep || (isSeller() ? myRep() : ''), created: inv.created || Date.now(), date: inv.date || today() });
  const stockOf = it => (st[it.id] ? r2(st[it.id].loc[invLoc] || 0) : (invLoc === SHOP ? num(it.openQty) : 0));

  // فاتورة المبيع: «نقدي/آجل» و«الدفعة» فوق، جنب «مراجعة» (مش جوّا «تعديل»)
  const payTop = inv.type === 'sale';
  const payFld = field({ k: 'pay', l: 'طريقة الدفع', t: 'select', opts: [['cash', 'نقدي'], ['credit', 'آجل (على الحساب)']] }, inv.pay);
  const payRowH = '<div id="payRow"><span>💵 دفعة</span><input name="payment" type="number" step="any" inputmode="decimal" placeholder="0" value=""><small id="payOld" class="old-eq"></small><small id="payRest" class="pay-rest"></small></div>';
  // شاشة البيع على الكمبيوتر والتابلت بالعرض: المواد بصورها على اليمين والسلة على اليسار — بالموبايل نفس الترتيب القديم
  const mqPos = INV_MQ;
  const paySeg = `<div class="pay-seg" role="group" aria-label="طريقة الدفع"><button type="button" data-act="payset" data-id="cash">${ico('cash')} نقدي</button><button type="button" data-act="payset" data-id="credit">${ico('clock')} آجل</button></div>`;
  const isSaleNew = inv.type === 'sale' && !orig;
  view.innerHTML = '<div class="pos-lay"><div class="pos-main">' + head(INV_TYPES[inv.type] + (orig ? ` رقم ${esc(documentDisplayNo(orig))}` : ' جديدة' + (isSeller() ? ` — مندوب: ${esc(myRep())}` : '')),
    `${orig ? `<button class="btn wa" data-act="wa">واتساب</button><button class="btn" data-act="receipt">🧾 إيصال</button><button class="btn" data-act="print">🖨 طباعة</button><button class="btn red" data-act="del">حذف</button><a class="btn" href="#/invoices">رجوع</a>` : ''}`) + `

  ${orig && documentRef(orig) ? `<p class="muted" style="overflow-wrap:anywhere">المرجع الثابت: <span dir="ltr">${esc(documentRef(orig))}</span>${documentNumberHistory(orig).length ? ` — الأرقام السابقة: ${esc(documentNumberHistory(orig).join("، "))}` : ""}</p>` : ""}
  ${orig && q.saved ? `<div class="saved-ok">✅ الفاتورة رقم ${esc(documentDisplayNo(orig))} محفوظة — ${orig.lines.length} مادة، ${fmt(orig.lines.reduce((s, l) => s + num(l.qty), 0))} قطعة</div>` : ''}
  ${negN ? `<div class="draft-note">🛒 أُضيفت ${negN} مادة كميتها بالسالب، كل منها بالكمية الناقصة وبسعر الشراء، وبتاريخ ${esc(inv.date)} (قبل أول عملية بيع لها) ليكون الربح صحيحاً. اختر المورد وطريقة الدفع ثم اضغط حفظ.</div>` : ''}
  <div class="inv-count-d">القطع: <b id="cntPcs">0</b></div>
  <div id="dirtyNote" class="dirty-note" hidden>⚠️ توجد تغييرات على هذه الفاتورة <b>لم تُحفظ بعد</b> — اضغط «💾 حفظ التعديلات» في الأسفل</div>
  ${restored ? (orig ? '<div class="draft-note">↩️ استُعيدت التعديلات غير المحفوظة على هذه الفاتورة. <button class="btn" data-act="discard">تراجع عنها</button></div>'
    : '<div class="draft-note">↩️ استُعيدت الفاتورة غير المحفوظة. <button class="btn red" data-act="clearAll">🗑 البدء من جديد</button></div>') : ''}
  <div class="search-wrap">
    ${payTop ? `<div class="pay-top">${paySeg}${payFld}${payRowH}</div>` : ''}
    <div class="scan-row">
      ${canScan() ? '<button class="sq-btn" data-act="cam" title="مسح بالكاميرا">▮▯▮</button>' : ''}
      <input id="scanIn" type="search" enterkeyhint="search" autocomplete="off" placeholder="أدخل اسم المادة أو الباركود لإضافتها إلى الفاتورة">
      <button class="sq-btn rev" data-act="review" title="مراجعة الفاتورة">👁 مراجعة</button>
    </div>
    <div id="sugg" class="sugg" hidden></div>
  </div>
  <div id="lastAdd" class="last-add" hidden></div>
  <div class="pt-h" id="ptH"></div><div class="pos-cats" id="posCats"></div><div class="pos-grid" id="posGrid"></div>
  </div><div class="pos-side">
  <div class="pos-cart-h"><h3>${ico('cart')} ${inv.type === 'sale' ? 'السلة' : 'المواد'} <span class="badge" id="cartCnt">0</span></h3>
    <button type="button" class="cust-chip" data-act="custPick" title="${sideSale ? 'اختيار الزبون' : 'اختيار المورد'}">${ico('user')}<span id="custName"></span></button></div>
  <div class="pos-scroll">
  <div id="ln" class="ln-list"></div>
  ${sideSale && inv.type === 'sale' ? `<button type="button" class="btn more-btn" data-act="more">✏️ تعديل <small id="moreSum"></small></button>` : ''}
  <div id="invMore" ${sideSale && inv.type === 'sale' ? 'hidden' : ''}>
  ${sideSale && inv.type === 'sale' ? '<div class="sheet-h"><b>✏️ تعديل الفاتورة</b><button type="button" class="btn pri" data-act="moreDone">✓ تم</button></div>' : ''}
  <div class="card">
    <div class="grid4">
      ${field({ k: 'date', l: 'التاريخ', t: 'date', req: 1 }, inv.date)}
      ${payTop ? '' : payFld}
      <div id="cashWrap">${field({ k: 'cashAcc', l: 'الصندوق', t: 'select', opts: accOpts(isSeller() ? [myBox()].filter(Boolean) : cashAccounts()) }, inv.cashAcc)}</div>
      <div class="party-wrap">${field({ k: 'party', l: sideSale ? 'العميل' : 'المورد', t: 'select', opts: accOpts(parties, sideSale ? '— اختر العميل —' : '— بدون —') }, inv.party)}
        ${isSeller() ? '' : `<button type="button" class="mini new-party" data-act="newParty">➕ ${sideSale ? 'زبون' : 'مورد'} جديد</button>`}</div>
      ${field({ k: 'cur', l: 'عملة الفاتورة', t: 'select', opts: curOpts() }, inv.cur)}
      <div id="rateWrap">${field({ k: 'rate', l: `سعر الصرف (${cur()} لكل 1 ${FX().sym})`, t: 'number' }, inv.rate)}</div>
      ${returnLink ? field({k:'returnOf',l:'الفاتورة الأصلية (اختياري)',t:'select',opts:returnOptions(),full:1},inv.returnOf||'') : ''}
    </div>
    ${orig && validCostPosting(orig) ? '<p class="ok">✓ تكلفة هذه الفاتورة مثبتة؛ لتصحيح القيم المالية استخدم مستنداً تصحيحياً بدلاً من تعديلها.</p>' : ''}
    ${returnLink ? '<p class="muted">'+(inv.type==='purchaseReturn'?'مرتجع الشراء المرتبط يخرج المخزون بتكلفة المتوسط المرجح وقت المرتجع، والفرق عن قيمة المورد يُعالج ضمن تكلفة المبيعات.':'المرتجع المرتبط يعكس تكلفة المبيع الأصلية للكمية المرتجعة.')+' تأكد من المرتجعات السابقة غير المرتبطة قبل الحفظ.</p>' : ''}
    ${!items.length ? `<p class="bad">لا توجد مواد. <a href="#/items">أضف مواد أولاً</a>.</p>` : ''}
  </div>
  <div class="card">
    <div class="inv-foot">
      ${field({ k: 'note', l: 'ملاحظات', t: 'textarea' }, inv.note)}
      <div class="tot-box">
        <div><span>الإجمالي</span><b id="tGross" class="n">0</b></div>
        <div><span>➖ حسم</span><input name="discount" type="number" step="any" inputmode="decimal" placeholder="0" value="${esc(inv.discount || '')}"></div>
        <small id="discOld" class="old-eq"></small>
        <div><span>➕ إضافة</span><input name="addition" type="number" step="any" inputmode="decimal" placeholder="0" value="${esc(inv.addition || '')}"></div>
        <input name="addNote" placeholder="سبب الإضافة/الحسم (أجور نقل…) — اختياري" value="${esc(inv.addNote || '')}" style="width:100%;font-size:13px">
        <div class="net"><span>الصافي</span><b id="tNet" class="n">0</b></div>
        <div id="tEq" class="muted" style="font-size:14px"></div>
        <div id="tOld" class="old-eq"></div>
        <small class="muted" id="tWords"></small>
        ${payTop ? '' : payRowH}
        <div id="tRest" class="old-eq"></div>
        <div id="tBal" class="old-eq"></div>
      </div>
    </div>
  </div>
  </div>
  <p id="limWarn" class="limit-warn" hidden></p>
  </div>
  <div class="pos-tot">
    <div><span>الإجمالي</span><b id="ptGross">0</b></div>
    <button type="button" data-act="discGo" title="تعديل الحسم والإضافة"><span>${ico('percent')} الحسم</span><b id="ptDisc" dir="ltr">0</b></button>
    <div id="ptAddR" hidden><span>الإضافة</span><b id="ptAdd" dir="ltr">0</b></div>
  </div>
  <div class="inv-bar">
    <div class="inv-bar-sum"><small class="bar-lbl">الصافي</small><small id="barInfo"></small><small id="prnPill" class="prn-pill"></small><b id="barNet">0</b><small id="barOld" class="old-bar"></small></div>
    ${sideSale && inv.type === 'sale' ? '<button type="button" class="btn bar-edit" data-act="more">✏️ تعديل <small id="barMoreSum"></small></button>' : ''}
    ${orig ? '' : `<button class="btn" data-act="saveNew"><span class="lb-m">＋ حفظ وجديد</span><span class="lb-d">${ico('plus')} ${isSaleNew ? 'إتمام وبيع جديد' : 'حفظ وجديد'}</span></button>`}
    <button class="btn pri" data-act="save">${orig ? '💾 حفظ التعديلات' : `<span class="lb-m">💾 حفظ</span><span class="lb-d">${ico('check')} ${isSaleNew ? 'إتمام البيع' : 'حفظ'}</span>`}</button>
    <button class="btn prt" data-act="savePrint"><span class="lb-m">🖨 حفظ وطباعة</span><span class="lb-d">${ico('print')} ${isSaleNew ? 'إتمام وطباعة' : 'حفظ وطباعة'}</span></button>
  </div>
  </div></div>`;

  const val = n => $(`[name="${n}"]`, view).value;
  const rate = () => num(val('rate'));
  const toggles = () => {
    const ps = $('[name=pay]', view), wkSel = sideSale && isWalkin(val('party'));
    if (wkSel && ps.value !== 'cash') ps.value = 'cash';
    const co = [...ps.options].find(o => o.value === 'credit'); if (co) co.disabled = wkSel;
    $('#cashWrap', view).style.visibility = val('pay') === 'cash' ? 'visible' : 'hidden';
    $('#payRow', view).style.display = $('#tRest', view).style.display = val('pay') === 'credit' ? '' : 'none';
    $('#rateWrap', view).style.visibility = inv.cur === 'fx' ? 'visible' : 'hidden';
    $$('.pay-seg button', view).forEach(b => { const on = b.dataset.id === val('pay'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  };
  const totals = () => {
    const g = inv.lines.reduce((s, l) => s + num(l.qty) * num(l.price), 0), n = g - num(val('discount')) + num(val('addition')), sym = docSym(inv);
    $('#tGross', view).textContent = fmt(g) + ' ' + sym; $('#tNet', view).textContent = fmt(n) + ' ' + sym;
    const eq = $('#tEq', view), R = inv.cur === 'fx' ? rate() : FX().rate;
    eq.textContent = !n || !R ? '' : inv.cur === 'fx' ? `المعادل: ${fmt(n * R)} ${cur()}` : `المعادل: ${fmt(n / R)} ${FX().sym}`;
    $('#tWords', view).textContent = n > 0 ? moneyWords(n, inv) : '';
    const nb = inv.cur === 'fx' ? n * rate() : n;
    $('#tOld', view).textContent = oldOn() && nb ? `الصافي بالعملة القديمة: ${oldAmt(nb)} ${cur()}` : '';
    $('#barOld', view).textContent = oldTxt(nb);
    const pv = num(val('payment')), tr = $('#tRest', view);
    { const dO = $('#discOld', view), dv = num(val('discount')); if (dO) dO.textContent = oldOn() && dv ? `الحسم بالقديم: ${oldAmt(toBase(dv))}` : ''; }
    { const po = $('#payOld', view); if (po) po.textContent = oldOn() && pv ? `بالقديم: ${oldAmt(toBase(pv))}` : ''; }
    { const pr = $('#payRest', view), rs = r2(n - pv); if (pr) { pr.textContent = !pv || !n || Math.abs(rs) < 0.01 ? (pv && n ? '✔ مدفوعة كاملة' : '') : rs > 0 ? `باقي عليه ${fmt(rs)}` : `له زيادة ${fmt(-rs)}`; pr.classList.toggle('plus', rs < 0); } }
    if (tr) tr.textContent = pv ? `الباقي على الحساب: ${fmt(n - pv)} ${sym}${oldOn() ? ` — الدفعة بالقديم: ${oldAmt(toBase(pv))}` : ''}` : '';
    // رصيد الزبون الحالي وبعد الفاتورة (بالجديد والقديم)
    const tb = $('#tBal', view), pa = acc(val('party')), lw = $('#limWarn', view);
    let lim = '';
    if (tb) {
      if (!pa || isWalkin(pa.id) || isSeller()) tb.innerHTML = '';
      else {
        const sg = ['sale', 'purchase'].includes(inv.type) ? 1 : -1;
        let cb = partyBal(pa);
        if (orig && orig.party === pa.id) {
          const op = paidBase(orig);
          cb -= ((orig.pay === 'credit' ? invTotals(orig).net * docRate(orig) : 0) - op) * sg;
        }
        const paidS = val('pay') === 'credit' ? toBase(pv) : nb, kamel = cb + nb * sg, after = kamel - paidS * sg;
        const o = x => (oldOn() ? ` <small>(بالقديم ${oldAmt(x)})</small>` : '');
        tb.innerHTML = `<table class="acc-sum">${oldOn() ? '<tr><th></th><th>جديد</th><th>قديم</th></tr>' : ''}` +
          [['مجموع الفاتورة', nb], ['الحساب القديم', cb], ['كامل الحساب', kamel], ['الدفعة', paidS], ['رصيد الحساب الحالي', after]]
            .map(([l, v], i) => `<tr class="${i === 4 ? 'last' : i === 2 ? 'mid' : ''}"><td>${l}</td><td class="n">${fmt(v)}</td>${oldOn() ? `<td class="n">${oldAmt(v)}</td>` : ''}</tr>`).join('') + '</table>';
        lim = inv.type === 'sale' && num(pa.limit) > 0 && after > num(pa.limit) + 0.001 ? `🚫 ${esc(pa.name)} سيتجاوز سقف الدين (${fmt(num(pa.limit))} ${esc(cur())}) بـ ${fmt(r2(after - num(pa.limit)))}` : '';
      }
    }
    if (lw) { lw.innerHTML = lim; lw.hidden = !lim; }
    const cnt = inv.lines.reduce((s, l) => s + num(l.qty), 0);
    const fields = { date: val('date'), pay: val('pay'), cashAcc: val('cashAcc'), party: val('party'), cur: inv.cur, rate: val('rate'), discount: val('discount'), addition: val('addition'), addNote: val('addNote'), note: val('note') };
    const dirty = orig ? sigOf(inv.lines, { ...fields, payment: val('payment') }) !== baseSig : inv.lines.length > 0;
    if (orig) {
      $('#dirtyNote', view).hidden = !dirty;
      const ok = $('.saved-ok', view); if (ok && dirty) ok.hidden = true;
      $('[data-act=save]', view).classList.toggle('pulse', dirty);
    }
    {
      try {
        if (!dirty) localStorage.removeItem(DRAFT);
        else localStorage.setItem(DRAFT, JSON.stringify({ lines: inv.lines, payment: val('payment'), inv: fields, at: Date.now(), base: baseSig, editBaseline }));
      } catch (e) { /* */ }
    }
    // عدد القطع: صغير فوق عاليسار (بشريط البرنامج)، وبالكمبيوتر جنب العنوان
    $('#cntPcs', view).textContent = fmt(cnt);
    const tc = $('#topCnt'); if (tc) { tc.hidden = false; tc.textContent = fmt(cnt) + ' قطعة'; }
    $('#barNet', view).textContent = fmt(n) + ' ' + sym;
    // السلة على الكمبيوتر: عدد المواد، اسم الزبون، والإجمالي والحسم فوق الصافي
    $('#cartCnt', view).textContent = fmt(inv.lines.length);
    { const pid = val('party'), cn = $('#custName', view); cn.textContent = pid ? accName(pid) : sideSale ? 'اختر الزبون' : 'اختر المورد'; cn.parentElement.classList.toggle('empty', !pid); }
    { const dv = num(val('discount')), ad = num(val('addition')); $('#ptGross', view).textContent = fmt(g) + ' ' + sym; $('#ptDisc', view).textContent = dv ? '− ' + fmt(dv) : '0'; $('#ptDisc', view).classList.toggle('on', !!dv); $('#ptAddR', view).hidden = !ad; $('#ptAdd', view).textContent = '+ ' + fmt(ad); }
    $('#barInfo', view).textContent = `${fmt(cnt)} قطعة${val('pay') === 'credit' ? ' — آجل' : ' — نقدي'}`;
    { const ms = $('#moreSum', view), bs = $('#barMoreSum', view); if (ms || bs) { const t = [accName(val('party')) || 'دون زبون', val('pay') === 'credit' ? 'آجل' : 'نقدي', val('date'), num(val('discount')) ? 'حسم ' + fmt(num(val('discount'))) + (oldOn() ? ` (${oldAmt(toBase(num(val('discount'))))} قديم)` : '') : '', num(val('payment')) ? 'دفعة ' + fmt(num(val('payment'))) : ''].filter(Boolean).join(' · '); if (ms) ms.textContent = t; if (bs) bs.textContent = t; } }
  };
  const toBase = x => (inv.cur === 'fx' ? num(x) * rate() : num(x));
  const lineOld = l => (oldOn() && num(l.price) ? `بالقديم: الإفرادي ${oldAmt(toBase(l.price))} — الإجمالي ${oldAmt(toBase(num(l.qty) * num(l.price)))}${num(l.cp) ? ` — المستهلك ${oldAmt(toBase(l.cp))}` : ''}` : '');
  const lineHtml = (l, i) => {
    const it = itemById(l.item) || { name: '(مادة محذوفة)' };
    const s = it.id ? stockOf(it) : 0, low = it.id && (s <= 0 || (num(it.minQty) > 0 && s <= num(it.minQty)));
    return `<div class="ln-card" data-i="${i}">
      <div class="ln-head">
        <button class="qb" data-act="inc" data-id="${i}" aria-label="زيادة">＋</button>
        <button class="qb minus" data-act="dec" data-id="${i}" aria-label="إنقاص">−</button>
        <span class="ln-no">${i + 1}</span>${it.id ? itAvHtml(it, 'ln-img') : ''}<b class="ln-name">${esc(it.name)}${l.vn ? ` <span class="ln-vn">(${esc(l.vn)})</span>` : ''}</b>
        ${it.id ? `<button class="qb edit" data-act="editItem" data-id="${i}" aria-label="تعديل المادة" title="تعديل المادة">✏️</button>` : ''}
        <button class="qb del" data-act="rmLine" data-id="${i}" aria-label="حذف">✕</button>
      </div>
      ${(it.variants || []).length || l.vn ? `<label class="ln-vsel"><span>النوع</span><select data-f="vn"><option value="">— دون نوع —</option>${[...new Set([...(it.variants || []), ...(l.vn ? [l.vn] : [])])].map(v => `<option${v === l.vn ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>` : ''}
      <div class="ln-row">
        <label><span>الكمية</span><input data-f="qty" type="number" step="any" inputmode="decimal" value="${esc(l.qty)}"></label>
        <label class="cp-s"><span>المستهلك</span><input data-f="cp" type="number" step="any" inputmode="decimal" value="${esc(l.cp ?? '')}"></label>
        <label class="unit"><span>الوحدة</span><b>${esc(it.unit || '—')}</b></label>
        <label><span>الإفرادي</span><input data-f="price" type="number" step="any" inputmode="decimal" value="${esc(l.price)}"></label>
        <label class="tot"><span>الإجمالي</span><b data-tot>${fmt(num(l.qty) * num(l.price))}</b></label>
      </div>
      <small class="old-eq" data-old>${lineOld(l)}</small>
      ${it.id ? `<small class="${low ? 'bad' : 'muted'}">المتوفر: ${fmt(s)} ${esc(it.unit || '')}${low ? (s <= 0 ? ' — نفدت المادة' : ' — قاربت المادة على النفاد') : ''}</small>` : ''}
    </div>`;
  };
  const draw = hl => {
    // الأحدث فوق: آخر مادة انضافت بتطلع أول شي، والقديم بينزل لتحت
    $('#ln', view).innerHTML = inv.lines.length ? inv.lines.map(lineHtml).reverse().join('')
      : `<div class="empty card">ابحث عن مادة بالاسم أو امسح الباركود لإضافتها للفاتورة</div>`;
    totals();
    if (hl != null && hl >= 0) { const c = $(`.ln-card[data-i="${hl}"]`, view); if (c) c.classList.add('flash'); }
  };
  // شريط واضح تحت البحث: شو آخر شي انضاف، وإذا انضاف على مادة موجودة من قبل
  const noteAdd = (it, merged, q, vn) => {
    const b = $('#lastAdd', view); if (!b) return;
    b.hidden = false; b.className = 'last-add' + (merged ? ' merged' : '');
    b.innerHTML = merged
      ? `⚠️ أُضيفت: <b>${esc(lineName({ vn }, it))}</b> × ${fmt(q)} — <b>مكررة</b>، وموجودة أيضاً في السطر رقم ${merged}`
      : `✓ أُضيفت: <b>${esc(lineName({ vn }, it))}</b> × ${fmt(q)} — أصبح المجموع <b>${fmt(inv.lines.reduce((s, l) => s + num(l.qty), 0))}</b> قطعة`;
  };
  // تحويل سعر من الليرة إلى عملة الفاتورة الحالية
  const toDoc = base => (inv.cur === 'fx' && rate() ? r2(base / rate()) : base);
  // فاتورة بالدولار بلا سعر صرف: ما منضيف مواد (سعرها بالليرة رح ينحسب دولار وينضرب بالسعر بعدين)
  const noRate = () => { if (inv.cur !== 'fx' || rate() > 0) return false; toast('اكتب سعر الصرف للفاتورة أولاً — ثم أضف المواد', 1); const r = $('[name=rate]', view); if (r) { openMore(); r.focus(); } return true; };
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
  const basePrice = it => (sideSale ? (custPrice(it) || num(it.sellPrice)) : (num(it.buyPrice) || r2(st[it.id]?.avg || 0)));
  // إضافة مادة: إذا كانت موجودة بالفاتورة تزيد الكمية
  // lastBase: كم كان عدد المادة قبل آخر إضافة — حتى «عدد 2» بعد تكرار الصنف تنضاف على القديم وما تمسحه
  let lastId = null, lastBase = 0;
  // فاتورة المبيع: لازم تختار العميل قبل ما تنزل أي مادة
  const needParty = () => sideSale && !val('party');
  // زبون/مورد جديد من الفاتورة نفسها: بينضاف وبينختار دغري بلا ما تضيع الفاتورة
  const newParty = (typed, then) => {
    if (isSeller()) return toast(NO_NEW_PARTY, 1);
    const parent = sideSale ? 'customers' : 'suppliers', p = acc(parent), word = sideSale ? 'الزبون' : 'المورد';
    if (!p) return toast('ما لقيت حساب ' + (sideSale ? 'العملاء' : 'الموردين'), 1);
    const d = $('#dlg'); if (d.open) d.close();
    modal(sideSale ? '➕ زبون جديد' : '➕ مورد جديد', fields([
      { k: 'name', l: 'الاسم', req: 1 }, { k: 'phone', l: 'الهاتف', t: 'tel' },
      { k: 'address', l: 'العنوان', full: 1 },
    ], { name: String(typed || '').trim() }), {
      saveText: 'حفظ واختياره',
      onSave: dd => {
        const name = String(dd.name || '').replace(/\s+/g, ' ').trim();
        if (!name) { toast('اكتب الاسم', 1); return false; }
        const same = (sideSale ? customers() : suppliers()).find(a => normAr(a.name) === normAr(name));
        if (same && !confirm(`يوجد ${word} باسم «${same.name}» مسبقاً. هل تريد إضافة واحد جديد بالاسم نفسه؟`)) return false;
        const na = { id: uid(), code: nextCode(p), name, type: p.type, parent, group: false, phone: String(dd.phone || '').trim(), address: String(dd.address || '').trim(), notes: '', aliases: [] };
        db.accounts.push(na); parties.push(na); save();
        const ps = $('[name=party]', view);
        ps.add(new Option(na.code + ' - ' + na.name, na.id)); ps.value = na.id;
        ps.dispatchEvent(new Event('input', { bubbles: true })); ps.dispatchEvent(new Event('change', { bubbles: true }));
        const si = $('.party-wrap .sx-in', view); if (si) si.value = '';
        toast(`✅ تمت إضافة ${word}: ${name}`);
        if (then) setTimeout(then, 50);
      },
    });
    setTimeout(() => { const n = $('#dlg [name=name]'); if (n) { n.focus(); n.select(); } }, 50);
  };
  let picking = false;
  const pickParty = then => {
    if (picking) return; picking = true;
    const list = parties;
    modal('👤 اختر العميل أولاً', `<input class="search" id="ppQ" placeholder="🔎 ابحث بالاسم أو الهاتف" autocomplete="off" style="margin-bottom:8px">
      ${isSeller() ? '' : '<button type="button" class="btn pp-new" id="ppNew">➕ زبون جديد</button>'}
      <div id="ppList" class="pp-list">${list.map(a => `<button type="button" class="pp-item${isWalkin(a.id) ? ' wk' : ''}" data-id="${a.id}" data-name="${esc(normAr((a.name || '') + ' ' + (a.phone || '')))}"><b>${esc(a.name)}</b>${isWalkin(a.id) ? '<small>نقدي — بيع مباشر</small>' : a.phone ? `<small>${esc(a.phone)}</small>` : ''}</button>`).join('') || (isSeller() ? '<p class="muted">لا يوجد عملاء — اطلب من المدير إضافتهم</p>' : '<p class="muted">لا يوجد عملاء — اضغط «➕ زبون جديد»</p>')}</div>`);
    const d = $('#dlg'), q = $('#ppQ', d);
    const done = () => { picking = false; d.removeEventListener('close', done); };
    d.addEventListener('close', done);
    // إذا الاسم مو موجود: «➕ إضافة «الاسم» كزبون جديد» بيطلع دغري تحت البحث
    q.oninput = () => {
      const t = normAr(q.value.trim()); let n = 0;
      $$('.pp-item', d).forEach(b => { const on = !t || b.dataset.name.includes(t); b.style.display = on ? '' : 'none'; if (on) n++; });
      if ($('#ppNew', d)) $('#ppNew', d).textContent = q.value.trim() ? `➕ إضافة «${q.value.trim()}» كزبون جديد` : '➕ زبون جديد';
      if ($('#ppNew', d)) $('#ppNew', d).classList.toggle('hot', !!t && !n);
      $('#ppList', d).scrollTop = 0; // كل بحث جديد بيبلّش من أول القائمة
    };
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const f = $$('.pp-item', d).find(b => b.style.display !== 'none'); if (f) f.click(); else if (q.value.trim()) newParty(q.value, then); } };
    if ($('#ppNew', d)) $('#ppNew', d).onclick = () => newParty(q.value, then);
    $('#ppList', d).onclick = e => {
      const b = e.target.closest('.pp-item'); if (!b) return;
      const sel = $('[name="party"]', view);
      if (![...sel.options].some(o => o.value === b.dataset.id)) sel.add(new Option(accName(b.dataset.id), b.dataset.id));
      sel.value = b.dataset.id; sel.dispatchEvent(new Event('change', { bubbles: true }));
      d.close(); toast('👤 ' + accName(b.dataset.id));
      if (then) setTimeout(then, 50);
    };
    setTimeout(() => q.focus(), 100);
  };
  const addItem = (it, vn) => {
    if (needParty()) { scanIn.value = ''; sugg.hidden = true; return pickParty(() => addItem(it, vn)); }
    if (noRate()) { scanIn.value = ''; sugg.hidden = true; return; }
    lastId = it.id;
    // الصنف المكرر بينضاف بسطر جديد لحاله (ما بيندمج مع القديم)
    const ex = inv.lines.find(l => l.item === it.id && (l.vn || '') === (vn || ''));
    lastBase = 0;
    inv.lines.push({ item: it.id, qty: 1, price: toDoc(basePrice(it)), cp: it.consumerPrice ? toDoc(num(it.consumerPrice)) : '', ...(vn ? { vn } : {}) });
    draw(inv.lines.length - 1); toNew(); // المادة الجديدة بتطلع فوق — منطلع لعندها حتى لو كنا نازلين لآخر القائمة
    navigator.vibrate?.(ex ? [40, 60, 40] : 40);
    noteAdd(it, ex ? inv.lines.indexOf(ex) + 1 : 0, 1, vn); toast((ex ? '⚠️ ' : '✓ ') + lineName({ vn }, it) + (ex ? ' — مكررة بسطر جديد' : ''), !!ex);
  };
  let payNow = 0;
  if (orig) payNow = db.vouchers.filter(v => v.inv === orig.id).reduce((x, v) => x + num(v.amount), 0);
  const showPay = () => { $('[name=payment]', view).value = payNow || ''; if (payNow && val('pay') !== 'credit') { $('[name=pay]', view).value = 'credit'; toggles(); } totals(); };
  const fromPaste = r => {
    if (!r.party && needParty()) return pickParty(() => fromPaste(r));
    if (noRate()) return;
    if (r.party) {
      const sel = $('[name="party"]', view);
      if (![...sel.options].some(o => o.value === r.party)) sel.add(new Option(accName(r.party), r.party));
      sel.value = r.party; $('[name="pay"]', view).value = sideSale && isWalkin(r.party) ? 'cash' : 'credit'; toggles();
    }
    let hl = null;
    r.lines.forEach(({ item, qty }) => {
      lastId = item;
      const it = db.items.find(x => x.id === item); if (!it) return;
      const ex = inv.lines.find(l => l.item === item);
      lastBase = 0;
      inv.lines.push({ item, qty, price: toDoc(basePrice(it)), cp: it.consumerPrice ? toDoc(num(it.consumerPrice)) : '' });
      if (r.lines.length === 1) { hl = inv.lines.length - 1; noteAdd(it, ex ? inv.lines.indexOf(ex) + 1 : 0, qty); }
    });
    payNow = r.pay || 0; showPay(); draw(hl); toNew();
    if (r.lines.length > 1 || r.skipped) toast(`أُضيفت ${r.lines.length} مادة${r.skipped ? ` — ${r.skipped} سطر لم يُضف` : ''}`);
  };
  const addByCode = code => { const it = findByCode(code); if (it) addItem(it, codeVariant(it, String(code).trim())); else toast('لا توجد مادة بهذا الباركود: ' + code, 1); };

  /* ---- البحث مع الاقتراحات ---- */
  const scanIn = $('#scanIn', view), sugg = $('#sugg', view);
  let matches = [], matchVn = [];
  const search = txt => {
    const qn = normAr(txt);
    if (!qn) return [];
    // كل كلمة لازم تكون بالاسم (حتى لو بلا فراغات: «12ق» = «12 ق»)، والأقرب بيطلع أول — ومنعرض لحد 40 نتيجة مش 8
    const words = qn.split(/\s+/), qc = qn.replace(/\s+/g, ''), code = txt.trim();
    const out = [];
    // مواد الزبون أول: اشتراها قبل (+30)، وكل مرة زيادة (+5 لحد +20)، وإذا آخر شراء من شهرين (+10)
    // — بتفرّق ضمن نفس نوع المطابقة بس (فرق الأنواع 100)، فالمطابقة التامة بتضل أول
    const hist = custHist(), t0 = Date.parse(today());
    const hb = it => {
      const h = hist && hist.get(it.id); if (!h) return 0;
      return 30 + Math.min(20, h.n * 5) + ((t0 - Date.parse(h.d)) / 864e5 <= 60 ? 10 : 0);
    };
    const rate = nm => {
      const nc = nm.replace(/\s+/g, '');
      if (!words.every(w => nm.includes(w) || nc.includes(w))) return -1;
      let sc = 0;
      if (nm === qn || nc === qc) sc += 400;
      else if (nm.startsWith(qn) || nc.startsWith(qc)) sc += 200;
      else if (nm.includes(qn) || nc.includes(qc)) sc += 100;
      const nw = nm.split(/\s+/);
      words.forEach(w => { if (nw.some(x => x.startsWith(w))) sc += 10; });
      return sc;
    };
    for (const it of items) {
      const nm = normAr(it.name);
      let sc = -1;
      if (code && itemCodes(it).some(c => c.startsWith(code))) sc = itemCodes(it).includes(code) ? 1000 : 500;
      else sc = rate(nm);
      if (it.hidden && sc < 1000) continue; // المادة المهملة: بس بالباركود الكامل
      if (sc >= 1000 && codeVariant(it, code)) { out.push([sc, nm.length, it, codeVariant(it, code)]); continue; }
      if (sc >= 0) out.push([sc + (sc < 500 ? hb(it) : 0), nm.length, it, '']);
      // الأنواع تحت البند (الاسم الحقيقي): بتنلقى باسمها أو باسم البند، وبتنضاف عالبند نفسه مع اسمها
      if (sc < 500) (it.variants || []).forEach(v => { const vs = rate(normAr(v + ' ' + it.name)); if (vs >= 0) out.push([vs - 1 + hb(it), normAr(v).length, it, v]); });
    }
    return out.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 40).map(x => ({ it: x[2], vn: x[3] }));
  };
  const showSugg = () => {
    const found = search(scanIn.value); matches = found.map(x => x.it); matchVn = found.map(x => x.vn);
    if (!scanIn.value.trim()) { sugg.hidden = true; return; }
    sugg.hidden = false; requestAnimationFrame(fitSugg);
    const hist = custHist();
    sugg.innerHTML = matches.length ? matches.map((it, i) => {
      const s = stockOf(it), low = s <= 0 || (num(it.minQty) > 0 && s <= num(it.minQty)), h = hist && hist.get(it.id);
      return `<button type="button" class="sg${h ? ' hist' : ''}" data-i="${i}">
        <b>${matchVn[i] ? `${esc(matchVn[i])} <small class="muted">← ${esc(it.name)}</small>` : esc(it.name)}</b>
        ${h ? `<small class="sg-hist">⭐ اشتراها ${times(h.n)}${agoTxt(h.d) ? ' · آخر مرة ' + agoTxt(h.d) : ''}</small>` : ''}
        <span class="sg-meta"><span>💰 ${fmt(toDoc(basePrice(it)))}${oldOn() ? ` <small class="muted">(${oldAmt(basePrice(it))} قديم)</small>` : ''}${sideSale && custPrice(it) ? ' <small class="muted">· آخر سعر له</small>' : ''}</span><span class="${s <= 0 ? 'bad' : ''}">📦 ${fmt(s)} ${esc(it.unit || '')}</span></span>
        ${low ? `<small class="bad">${s <= 0 ? 'نفدت المادة' : 'قاربت المادة على النفاد'}</small>` : ''}
      </button>`;
    }).join('') + newBtn() : smartHtml() + newBtn();
    sugg.scrollTop = 0; // كل بحث جديد بيبلّش من أول القائمة (مش من مكان ما كنت نازل فيها)
  };
  // ➕ مادة جديدة من نفس البحث: «اسم المادة» أو «اسم المادة عدد 3»
  const newSplit = t => { const m = String(t).trim().match(/^(.*?)\s*عدد\s*(\d+(?:\.\d+)?)\s*$/); return m ? { name: m[1].trim(), qty: +m[2] } : { name: String(t).trim(), qty: 1 }; };
  const newBtn = () => {
    const { name } = newSplit(scanIn.value);
    if (/^\d{4,}$/.test(name) && !findByCode(name)) return `<button type="button" class="sg sg-new" data-new="1"><b>➕ مادة جديدة بهذا الباركود: «${esc(name)}»</b><small class="muted">اكتب اسمها وسعرها لتُضاف إلى الفاتورة</small></button>`;
    if (!name || /^\d+$/.test(name) || db.items.some(x => normAr(x.name) === normAr(name))) return '';
    return `<button type="button" class="sg sg-new" data-new="1"><b>➕ مادة جديدة: «${esc(name)}»</b><small class="muted">تُضاف إلى المواد وإلى الفاتورة فوراً</small></button>`;
  };
  const quickNew = () => {
    if (isSeller()) { sugg.hidden = true; return toast('🔒 لا يمكن إضافة مواد جديدة في وضع البائع — اطلب من المدير إضافتها', 1); }
    const sp = newSplit(scanIn.value), qty = sp.qty; sugg.hidden = true;
    // إذا المكتوب رقم (باركود ما إله مادة) ← بيروح لخانة الباركود والاسم فاضي
    const isCode = /^\d{4,}$/.test(sp.name), name = isCode ? '' : sp.name;
    const pk = sideSale ? 'sellPrice' : 'buyPrice';
    const f = modal('➕ مادة جديدة', fields([
      { k: 'name', l: 'اسم المادة', req: 1, full: 1 },
      { k: 'barcode', l: 'الباركود (اختياري — لأكثر من باركود: كل واحد في سطر)', t: 'textarea', full: 1 },
      { k: 'price', l: sideSale ? 'سعر المبيع' : 'سعر الشراء', t: 'number' },
      { k: 'other', l: sideSale ? 'سعر الشراء' : 'سعر المبيع', t: 'number' },
      { k: 'consumerPrice', l: 'سعر المستهلك', t: 'number' },
      { k: 'unit', l: 'الوحدة' }, { k: 'qty', l: 'العدد بالفاتورة', t: 'number' },
    ], { name, barcode: isCode ? sp.name : '', unit: 'قطعة', qty }) + (canScan() ? `<button type="button" class="btn" id="qnScan" style="margin-top:8px">📷 إضافة باركود بالكاميرا</button>` : ''), {
      saveText: '➕ إضافة',
      onSave: d => {
        const nm = d.name.trim(); if (!nm) return false;
        if (db.items.some(x => normAr(x.name) === normAr(nm))) { toast('في مادة بنفس الاسم', 1); return false; }
        const barcodes = parseCodes(d.barcode);
        for (const c of barcodes) { const other = findByCode(c); if (other) { toast(`الباركود ${c} مستخدم للمادة: ${other.name}${codeVariant(other, c) ? ` (${codeVariant(other, c)})` : ''}`, 1); return false; } }
        const R = inv.cur === 'fx' && rate() ? rate() : 1;
        const it = { id: uid(), code: nextItemCode(), barcodes, aliases: [], aliasKeys: [], group: null, name: nm, unit: (d.unit || '').trim(), minQty: 0,
          buyPrice: 0, sellPrice: 0, consumerPrice: r2(num(d.consumerPrice) * R), openQty: 0, openCost: 0 };
        it[pk] = r2(num(d.price) * R);
        it[sideSale ? 'buyPrice' : 'sellPrice'] = r2(num(d.other) * R);
        if (it.buyPrice) it.buyOk = 1;
        fillPrices(it);
        if (priceBad(it.sellPrice, it.buyPrice)) { toast(priceBadMsg('', it.sellPrice, it.buyPrice), 1); return false; }
        db.items.push(it); items.push(it); save();
        scanIn.value = '';
        fromPaste({ party: '', lines: [{ item: it.id, qty: num(d.qty) || 1 }], pay: payNow });
        toast('✅ تمت إضافة المادة: ' + nm);
        setTimeout(() => scanIn.focus(), 300);
      },
    });
    const ta = $('[name=barcode]', f);
    ta.rows = 1;
    ta.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ta.value = ta.value.replace(/\s*$/, '') + '\n'; } });
    const qs = $('#qnScan', f);
    if (qs) qs.onclick = () => scanBarcode(c => { const cur = parseCodes(ta.value); if (!cur.includes(c)) ta.value = [...cur, c].join('\n'); toast('تمت إضافة الباركود ' + c); });
    // تحت كل سعر: نفس السعر بالعملة القديمة — بيتحدّث وإنت عم تكتب (متل بطاقة المادة)
    if (oldOn()) ['price', 'other', 'consumerPrice'].forEach(k => {
      const inp = $(`#dlg [name=${k}]`); if (!inp) return;
      const h = document.createElement('div'); h.className = 'amt-old'; inp.closest('.fld').appendChild(h);
      const upd = () => { const v = num(inp.value); h.textContent = v ? `بالعملة القديمة: ${oldAmt(toBase(v))}` : ''; };
      inp.addEventListener('input', upd); upd();
    });
    setTimeout(() => { const pi = $(name ? '#dlg [name=price]' : '#dlg [name=name]'); if (pi) pi.focus(); }, 80);
  };
  // بحث ذكي: «بسكوت الالف 12 قطعه عدد 3» ← يفهم الأرقام والتعبئة والتسميات المحفوظة
  let smartRes = null;
  const smart = txt => {
    if (!window.OrderPaste || !window.Voice) return null;
    const line = OrderPaste.parseLine(Voice.spokenNums(txt));
    if (!line || line.kind === 'pay') return null;
    OrderPaste.reset();
    const ln = OrderPaste.asItem(line);
    return { ln, qty: line.qty || 1, m: OrderPaste.best(ln, items.filter(it => !it.hidden)) };
  };
  const smartHtml = () => {
    smartRes = smart(scanIn.value);
    const it = smartRes && smartRes.m.it && !smartRes.m.weak ? smartRes.m.it : null;
    return `${it ? `<button type="button" class="sg" data-smart="1"><b>🤖 هل تقصد: ${esc(it.name)} × ${fmt(smartRes.qty)}</b><span class="sg-meta"><span>💰 ${fmt(toDoc(basePrice(it)))}</span><span>📦 ${fmt(stockOf(it))}</span></span></button>` : '<div class="muted" style="padding:10px 12px">لم يُعثر على مادة بهذا الاسم</div>'}
      <button type="button" class="sg" data-teach="1"><b>❓ ${it ? 'لا، ليست هي، ' : ''}عرّفني عليها</b><small class="muted">اخترها مرة واحدة ليُحفظ هذا الاسم</small></button>`;
  };
  const addSmart = it => { const q = smartRes ? smartRes.qty : 1; const txt = scanIn.value; scanIn.value = ''; sugg.hidden = true; fromPaste({ party: '', lines: [{ item: it.id, qty: q }], pay: payNow }); toast(`✓ ${it.name} × ${fmt(q)}`); kbBack(); return txt; };
  const teach = () => { const r = smartRes || smart(scanIn.value); const raw = scanIn.value.trim(); if (!r) return; sugg.hidden = true; Voice.askItem(r.ln, raw.replace(/\s*عدد.*$/, '')).then(it => { if (it) { smartRes = r; addSmart(it); } }); };
  // بعد بحث بالأرقام الموبايل بيضل على كيبورد الأرقام والرموز — منرجّعه لحروف اللغة أول ما تخلّص (تضيف المادة)
  // (تبديل inputmode والخانة مفتوحة بيخلّي الكيبورد يعيد اختيار تخطيطه: أرقام لحظة ثم العادي ← حروف)
  let kbNum = false;
  scanIn.addEventListener('input', e => { if (!scanIn.value) kbNum = false; else if (e.data && /\S/.test(e.data)) kbNum = /[\d٠-٩۰-۹]/.test(e.data); }); // الفراغ ما بيغيّر شي (موجود بالتخطيطين)
  const kbBack = () => {
    if (!kbNum) return; kbNum = false;
    if (document.activeElement !== scanIn) return;
    scanIn.setAttribute('inputmode', 'numeric');
    setTimeout(() => scanIn.removeAttribute('inputmode'), 80);
  };
  const pick = (it, vn) => { scanIn.value = ''; sugg.hidden = true; addItem(it, vn); scanIn.focus(); kbBack(); };
  // الكبس على اقتراح ما بيشيل التركيز عن البحث — هيك الكيبورد بيضل مفتوح للمادة الجاية
  sugg.addEventListener('mousedown', e => e.preventDefault());
  // أزرار ＋ − ✕ ما بتشيل التركيز (الكيبورد بيضل متل ما هو)
  view.addEventListener('mousedown', e => { if (e.target.closest('.ln-card .qb')) e.preventDefault(); });
  // تثبيت الصفحة عالمادة يلي عم تعدّلها: لما تكبس ＋ − أو تغيّر العدد والكيبورد مفتوح ما بتنط الصفحة لفوق
  let lineActAt = 0;
  const anchorCard = card => {
    if (!card) return;
    lineActAt = Date.now();
    const top0 = card.getBoundingClientRect().top;
    const fix = () => { if (!card.isConnected) return; const d = card.getBoundingClientRect().top - top0; if (Math.abs(d) > 2) window.scrollBy(0, d); };
    requestAnimationFrame(fix); [120, 300, 600, 900].forEach(t => setTimeout(fix, t));
  };
  view.addEventListener('pointerdown', e => { const c = e.target.closest('.ln-card'); if (c && e.target.closest('.qb:not(.edit), input')) lineActAt = Date.now(); }, true);
  // أزرار + و − بالمادة: ما منخلّي الكبسة تنقل التركيز (الكيبورد بيتسكّر بهدوء)،
  // وإذا الموبايل نطّ بالصفحة لفوق خلال ثانيتين منرجّعها لنفس المكان
  view.addEventListener('pointerdown', e => {
    const b = e.target.closest('.ln-card .qb:not(.edit)'); if (!b) return;
    e.preventDefault();
    // الكيبورد بيضل مفتوح: ما منشيل التركيز عن الخانة، وإذا المتصفح نقله للزر منرجّعه بلا ما تتحرك الصفحة
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae.matches('input, textarea')) {
      const back = () => { if (ae.isConnected && document.activeElement !== ae) ae.focus({ preventScroll: true }); };
      b.addEventListener('focus', back, { once: true });
      setTimeout(() => { b.removeEventListener('focus', back); back(); }, 0);
    }
    const y0 = window.scrollY; if (y0 < 250) return;
    const until = Date.now() + 2000;
    const guard = () => {
      if (Date.now() > until) return window.removeEventListener('scroll', guard);
      if (window.scrollY < y0 - 200) window.scrollTo(0, y0);
    };
    window.addEventListener('scroll', guard, { passive: true });
    [150, 400, 800, 1300, 1900].forEach(t => setTimeout(guard, t));
    setTimeout(() => window.removeEventListener('scroll', guard), 2100);
  }, true);
  // لما تكبس على خانة رقم (كمية، سعر) بيتحدّد الرقم كله — بتكتب الجديد دغري بداله
  view.addEventListener('focusin', e => {
    const t = e.target; if (!t.matches || !t.matches('.ln-card input[type=number]')) return;
    setTimeout(() => { try { t.select(); } catch (er) { /* */ } }, 30);
  });
  scanIn.addEventListener('input', showSugg);
  // قائمة الاقتراحات ما لازم تنزل تحت الكيبورد: منطلّع البحث لفوق ومنحدد طول القائمة حسب المساحة الظاهرة
  function fitSugg() {
    if (!view.contains(sugg)) return;
    fitDrop(sugg, 140, true);
  }
  const toTop = () => {
    if (!view.contains(scanIn)) return;
    const tb = $('.top'), off = tb && getComputedStyle(tb).display !== 'none' ? tb.offsetHeight : 0;
    window.scrollTo({ top: Math.max(0, $('.search-wrap', view).getBoundingClientRect().top + window.scrollY - off - 6) });
    fitSugg();
  };
  // بعد إضافة مادة: الأحدث بتطلع أول القائمة — منطلع لعندها (تحت خانة البحث الثابتة) حتى لو كنا نازلين لآخر القائمة
  const toNew = () => {
    if (mqPos.matches) { const sc = $('.pos-scroll', view); if (sc) sc.scrollTop = 0; return; }
    const ln = $('#ln', view), sw = $('.search-wrap', view); if (!ln || !sw) return;
    const tb = $('.top'), off = tb && getComputedStyle(tb).display !== 'none' ? tb.offsetHeight : 0;
    const y = ln.getBoundingClientRect().top + window.scrollY - off - sw.offsetHeight - 8;
    if (window.scrollY > y) window.scrollTo({ top: Math.max(0, y) });
  };
  // وقت الكتابة منخبّي شريط المجموع تحت حتى ما يغطّي الاقتراحات
  // (بس طول ما قائمة الاقتراحات ظاهرة — أول ما تختفي برجع الشريط وزر الحفظ)
  new MutationObserver(() => view.classList.toggle('typing', !sugg.hidden)).observe(sugg, { attributes: true, attributeFilter: ['hidden'] });
  // منطلّع البحث لفوق بس إذا إنت كبست عالبحث — مش إذا كنت عم تعدّل عدد مادة
  const toTopSafe = () => { if (Date.now() - lineActAt > 1500) toTop(); };
  // الكيبورد مفتوح على البحث (الخانة ثابتة فوق) وبلّشت تنزل بإصبعك: منسكّر الكيبورد هلق
  // — هيك لما تكبس + تحت ما بيرجع الموبايل يطلّعك لخانة البحث فوق
  const blurOnScroll = () => {
    if (!view.contains(scanIn)) return window.removeEventListener('touchmove', blurOnScroll);
    if (document.activeElement === scanIn && sugg.hidden) scanIn.blur();
  };
  window.addEventListener('touchmove', blurOnScroll, { passive: true });
  scanIn.addEventListener('focus', () => { if (Date.now() - lineActAt < 1500) return; setTimeout(toTopSafe, 300); setTimeout(toTopSafe, 700); });
  if (window.visualViewport) {
    const onVV = () => { if (!view.contains(scanIn)) return window.visualViewport.removeEventListener('resize', onVV); fitSugg(); };
    window.visualViewport.addEventListener('resize', onVV);
  }
  scanIn.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const c = scanIn.value.trim(); if (!c) return;
    const qm = window.Voice && normAr(Voice.spokenNums(c)).match(/^(?:عدد|العدد|كميه)\s*(\d+(?:\.\d+)?)$/);
    if (qm) { const it = InvHook.setQty(+qm[1]); scanIn.value = ''; sugg.hidden = true; kbBack(); return it ? toast(it.base ? `⚠️ ${it.name}: ${fmt(it.base)} + ${fmt(+qm[1])} = ${fmt(it.total)}` : `✓ ${it.name} × ${fmt(+qm[1])}`) : toast('لا توجد مواد في الفاتورة', 1); }
    // «اسم المادة كامل + رقم» (حتى لو بالاسم أرقام متل بسكوت 1000 دبل 3) — الرقم الأخير هو العدد
    const nm = c.match(/^(.+?)\s+(?:عدد\s*)?(\d+(?:\.\d+)?)$/);
    const byName = nm && db.items.find(x => normAr(x.name) === normAr(nm[1]));
    if (byName && !findByCode(c) && !db.items.some(x => normAr(x.name) === normAr(c))) {
      fromPaste({ party: '', lines: [{ item: byName.id, qty: +nm[2] }], pay: payNow });
      scanIn.value = ''; sugg.hidden = true; scanIn.focus(); kbBack(); return;
    }
    const exact = findByCode(c);
    if (exact) pick(exact, codeVariant(exact, c));
    else if (matches.length === 1) pick(matches[0], matchVn[0]);
    else if (matches.length > 1) { sugg.hidden = false; toast(`توجد ${matches.length} مواد بهذا الاسم — اختر واحدة من القائمة`, 1); }
    else if (!matches.length) {
      smartRes = smart(c);
      if (smartRes && smartRes.m.it && smartRes.m.sure) addSmart(smartRes.m.it);
      else if (smartRes && smartRes.m.it && !smartRes.m.weak) showSugg();
      else if (smartRes && !/^\d+$/.test(c)) teach();
      else if (/^\d{4,}$/.test(c) && !isSeller()) { toast('باركود جديد: ' + c + ' — اكتب اسم المادة وسعرها', 1); return quickNew(); }
      else { toast('لا توجد مادة بهذا الاسم أو الباركود: ' + c, 1); scanIn.value = ''; sugg.hidden = true; }
    }
    scanIn.focus(); // لقارئ الباركود: يبقى المؤشر جاهزاً للمسحة التالية
  });
  sugg.addEventListener('click', e => {
    const b = e.target.closest('.sg'); if (!b) return;
    if (b.dataset.smart) return addSmart(smartRes.m.it);
    if (b.dataset.teach) return teach();
    if (b.dataset.new) return quickNew();
    pick(matches[+b.dataset.i], matchVn[+b.dataset.i]);
  });
  const outside = e => { if (!view.contains(scanIn)) return document.removeEventListener('click', outside); if (!e.target.closest('.search-wrap')) sugg.hidden = true; };
  document.addEventListener('click', outside);

  /* ---- البحث الصوتي ---- */
  const voice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r = new SR(); r.lang = 'ar-SY'; r.interimResults = false; r.maxAlternatives = 1;
    toast('🎤 احكِ اسم المادة…');
    r.onresult = ev => { scanIn.value = ev.results[0][0].transcript; kbNum = false; showSugg(); scanIn.focus(); };
    r.onerror = () => toast('تعذّر التعرف على الصوت', 1);
    r.start();
  };

  view.oninput = e => {
    const card = e.target.closest('.ln-card');
    if (card && e.target.dataset.f) {
      lineActAt = Date.now();
      const l = inv.lines[card.dataset.i]; l[e.target.dataset.f] = e.target.value;
      $('[data-tot]', card).textContent = fmt(num(l.qty) * num(l.price)); $('[data-old]', card).textContent = lineOld(l); totals();
    } else if (e.target.name === 'payment') { payNow = num(e.target.value); totals(); }
    else if (['discount', 'addition', 'rate'].includes(e.target.name)) totals();
    else if (e.target.name === 'party') totals();
  };
  const onCh = view.onchange = e => {
    // تغيير النوع بالسطر ← منحدّث اسمه فوق
    if (e.target.dataset && e.target.dataset.f === 'vn') { const c = e.target.closest('.ln-card'); if (c) { const l = inv.lines[c.dataset.i]; if (!l.vn) delete l.vn; draw(+c.dataset.i); } return; }
    if (e.target.name === 'pay') {
      if (e.target.value === 'credit' && sideSale && isWalkin(val('party'))) toast('«زبون عام» نقدي دائماً — للبيع الآجل اختر اسم الزبون', 1);
      toggles(); totals();
    }
    else if (e.target.name === 'party' && sideSale) {
      if (isWalkin(e.target.value)) { const wasCredit = val('pay') !== 'cash'; toggles(); totals(); if (wasCredit) toast('«زبون عام» = نقدي'); }
      // زبون باسمه: آجل افتراضياً (وفيك ترجّعه نقدي من «طريقة الدفع»)
      else if (e.target.value) { $('[name=pay]', view).value = 'credit'; toggles(); totals(); }
      else toggles();
      renderGrid();
      if (!inv.lines.length) return;
      let n = 0;
      inv.lines.forEach(l => { const it = db.items.find(x => x.id === l.item); if (!it) return; const np = toDoc(basePrice(it)); if (np && np !== num(l.price)) { l.price = np; n++; } });
      if (n) { draw(); toast(`💰 تغيّر سعر ${n} مادة حسب ${e.target.value && !isWalkin(e.target.value) ? 'آخر بيع لـ' + accName(e.target.value) : 'بطاقة المادة'}`); }
    }
    else if (e.target.name === 'cur') {
      const to = e.target.value, R = rate();
      if (to === 'fx' && !R) {
        // بلا سعر صرف ما منحوّل للدولار: الأسعار رح تنحسب غلط
        const r = num(prompt(`سعر الصرف: كم ${cur()} لكل 1 ${FX().sym}؟`, '') || 0);
        if (!(r > 0)) { e.target.value = inv.cur; return toast('لم تتغيّر العملة — يلزم سعر صرف', 1); }
        $('[name=rate]', view).value = r; return onCh(e);
      }
      if (R && to !== inv.cur && inv.lines.some(l => num(l.price)) && confirm('تحويل الأسعار المدخلة إلى العملة الجديدة حسب سعر الصرف؟')) {
        const c = x => (num(x) ? r2(to === 'fx' ? num(x) / R : num(x) * R) : x);
        inv.lines.forEach(l => { l.price = c(l.price); l.cp = c(l.cp); });
        ['discount', 'addition', 'payment'].forEach(k => { const d = $(`[name=${k}]`, view); d.value = c(d.value) || ''; });
        payNow = num(val('payment'));
      }
      inv.cur = to; toggles(); draw(); renderGrid();
    }
  };
  // «✏️ تعديل»: كل خانات الفاتورة (الزبون، الدفع، التاريخ، الحسم، الدفعة، الملاحظات) مخبّاية تحت زر واحد
  // ✏️ تعديل الفاتورة (العميل، التاريخ، الحسم، الدفعة…): بنافذة لحالها فوق الفاتورة، و«✓ تم» بترجّعك عليها
  const openMore = (on = true) => {
    const m = $('#invMore', view); if (!m || !$('[data-act=more]', view)) return;
    m.hidden = !on; m.classList.toggle('sheet', on); document.body.classList.toggle('sheet-open', on);
    $$('[data-act=more]', view).forEach(b => b.classList.toggle('on', on));
    if (on) m.scrollTop = 0;
  };
  let savedAt = 0;
  const doSave = async (andNew, print, target) => {
    if (!canSaveDocument() || Date.now() - savedAt < 2000) return; // منع الحفظ المكرر بكبستين ورا بعض
    if(orig && !financialEditCurrent('invoices',id,editBaseline)) return;
    const lines = inv.lines.filter(l => l.item && num(l.qty) > 0).map(l => ({ item: l.item, qty: num(l.qty), price: num(l.price), cp: num(l.cp), ...(l.vn ? { vn: l.vn } : {}) }));
    if (!lines.length) return toast('أضف مادة واحدة على الأقل بكمية صحيحة', 1);
    const pay = val('pay'), party = val('party'), cashAcc = val('cashAcc');
    if (sideSale && !party) { openMore(); const ps = $('[name=party]', view); ps.focus(); ps.scrollIntoView({ block: 'center' }); return toast(`يجب اختيار اسم العميل قبل الحفظ (للبيع المباشر اختر «${WALKIN_NAME}»)`, 1); }
    if (sideSale && isWalkin(party) && pay !== 'cash') return toast(`«${WALKIN_NAME}» نقدي دائماً — لا يمكن البيع له بالآجل`, 1);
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
    // Shop sales remain possible offline, but worsening shortages require explicit acknowledgement.
    if(invLoc===SHOP && inv.type==='sale') {
      const currentStock=engine().stock;
      const previous=orig && orig.type==='sale' && locOf(orig)===SHOP ? orig.lines : [];
      const warnings=saleStockWarnings(currentStock,db.items,lines,previous,SHOP);
      if(warnings.length) {
        const msg=warnings.map(x=>'• '+x.name+': الموجود '+fmt(x.before)+'، بعد الحفظ '+fmt(x.after)).join('\n');
        if(!confirm('⚠️ هذا البيع سيزيد عجز مخزون المحل حسب آخر البيانات المتاحة على الجهاز.\n'+msg+'\n\nقد تكون بيانات أجهزة أخرى لم تصل بعد. هل تريد تسجيل البيع الفعلي والمتابعة؟')) return;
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
    const out = { ...inv, date: val('date'), pay, party, cashAcc: pay === 'cash' ? cashAcc : '', cur: inv.cur, rate: inv.cur === 'fx' ? rate() : '', discount: num(val('discount')), addition: num(val('addition')), addNote: val('addNote').trim(), note: val('note'), lines };
    if (returnLink) {
      const link = $('[name=returnOf]',view)?.value || '';
      if (link) out.returnOf=link; else delete out.returnOf;
    }
    const fxLinked=orig && db.vouchers.some(v=>validFxSettlement(v)?.invoiceId===orig.id);
    const financiallyLinked=orig && (validCostPosting(orig) || fxLinked || db.invoices.some(d=>d.returnOf===orig.id));
    if (financiallyLinked && costPostingKey(orig)!==costPostingKey(out))
      return toast('التكلفة مثبتة: لا يمكن تغيير القيم المالية للفاتورة؛ استخدم مستنداً تصحيحياً',1);
    if (fxLinked && r2(num(val('payment')))!==r2(db.vouchers.filter(v=>v.inv===orig.id).reduce((a,v)=>a+num(v.amount),0)))
      return toast('هناك تسويات صرف مرتبطة؛ لا يمكن تغيير الدفعة الأصلية',1);
    if (!orig) {
      out.id=uid(); out.created=Date.now();
      if (out.returnOf) {
        try { out.costPosting=createLinkedReturnPosting(out); }
        catch(e) { return toast(e.message,1); }
      } else if (postingEnabled && out.type==='sale') {
        out.costPosting=createSaleCostPosting(out) || undefined;
        if (!out.costPosting && !confirm('تعذّر تثبيت تكلفة فعلية لهذه الفاتورة (مخزون ناقص أو تكلفة غير مؤكدة). هل تريد الحفظ بالطريقة التقديرية السابقة؟')) return;
      }
    } else if (out.returnOf && !validCostPosting(orig)) {
      // Do not retrofit historical documents silently.
      if (out.returnOf!==orig.returnOf) return toast('ربط التكلفة متاح للمرتجعات الجديدة فقط',1);
    }
    try { checkFrozenInventoryChange({...db,invoices:db.invoices.filter(x=>x.id!==out.id).concat(out)}); }
    catch(e) { return toast(e.message,1); }
    // أسعار ناقصة ببطاقة المادة: منعبّيها بعد اجتياز جميع الفحوصات.
    if (inv.type==='sale') lines.forEach(l=>{const it=db.items.find(x=>x.id===l.item);if(it) fillPrices(it,toBase(l.price));});
    if (!orig) {
      // فواتير المندوب: معزولة بترقيم لحالها واسمه عليها
      if (isSeller()) out.rep = myRep();
      if (isSeller() && db.settings.waAuto === '1' && party && !isWalkin(party)) out.waReq = Date.now();
      delete out.nl; Object.assign(out, newNo(out.type + (out.rep ? '@' + out.rep : ''))); db.invoices.push(out);
    }
    else {
      // منلاقي الفاتورة برقمها (id) مش بالكائن — حتى لو المزامنة جدّدتها بالخلفية ما يضيع الحفظ
      const ix = db.invoices.findIndex(x => x.id === orig.id);
      if (ix >= 0) db.invoices[ix] = out; else db.invoices.push(out);
    }
    // الدفعة مع الفاتورة = سند قبض/دفع مربوط فيها
    const pv = pay === 'credit' && party ? r2(num(val('payment'))) : 0;
    const linked = db.vouchers.filter(v => v.inv === out.id);
    if (!fxLinked && pv > 0) {
      const vt = ['sale', 'purchaseReturn'].includes(out.type) ? 'receipt' : 'payment';
      const o = { date: out.date, acc: party, amount: pv, note: `دفعة على ${INV_TYPES[out.type]} رقم ${out.no}`, cur: out.cur === 'fx' ? 'fx' : 'base', rate: out.cur === 'fx' ? out.rate : '' };
      if (linked[0]) Object.assign(linked[0], o, { type: vt });
      else db.vouchers.push({ id: uid(), type: vt, ...newNo(vt + (out.rep ? '@' + out.rep : '')), cashAcc: (isSeller() ? myBox()?.id : null) || cashAccounts()[0]?.id || 'cash', created: Date.now() + 1, inv: out.id, ...(out.rep ? { rep: out.rep } : {}), ...o });
    }
    const keep = pv > 0 ? linked[0] : null;
    if (!fxLinked && linked.some(v => v !== keep)) db.vouchers = db.vouchers.filter(v => v.inv !== out.id || v === keep);
    savedAt = Date.now();
    // سعر المستهلك ثابت للكل: أي تعديل عليه بالفاتورة بينحفظ ببطاقة المادة
    lines.forEach(l => { const it = db.items.find(x => x.id === l.item); if (it && num(l.cp)) { const b = r2(num(l.cp) * docRate(out)); if (b !== num(it.consumerPrice)) it.consumerPrice = b; } });
    if (!(await saveConfirmed())) return;
    dropDraft(); navigator.vibrate?.([60, 40, 60]); toast(`✅ انحفظت الفاتورة رقم ${out.no} — ${lines.length} مادة`);
    // حفظ وطباعة ← منرجع عالرئيسية | حفظ / حفظ التعديلات ← منضل بنفس الفاتورة وبنفس المكان
    leaveGuard = null;
    if (target) go(target);
    else if (print) go('#/');
    else if (andNew) go('#/invoice/new?type=' + out.type);
    else { keepScrollY = window.scrollY; go('#/invoice/' + out.id + '?saved=1'); }
    if (print && window.Receipt) Receipt.printDirect(out);
  };
  const step = (i, d) => {
    const l = inv.lines[+i]; const nq = r2(num(l.qty) + d);
    if (nq <= 0) { inv.lines.splice(+i, 1); draw(); return; }
    l.qty = nq;
    const card = $(`.ln-card[data-i="${i}"]`, view);
    anchorCard(card);
    $('[data-f=qty]', card).value = nq; $('[data-tot]', card).textContent = fmt(nq * num(l.price)); $('[data-old]', card).textContent = lineOld(l); totals();
  };
  onAct(view, {
    cam: () => scanBarcode(addByCode),
    paste: () => window.OrderPaste && OrderPaste.open({ sideSale, onDone: r => fromPaste({ ...r, pay: r.pay ? toDoc(r.pay) : 0 }) }),
    mic: () => (window.Voice ? Voice.listen() : voice()),
    // 👁 مراجعة: صورة الفاتورة متل ما رح تنطبع (حتى لو لسا ما انحفظت)
    review: async () => {
      if (!window.Receipt) return;
      const lines = inv.lines.filter(l => l.item && num(l.qty) > 0).map(l => ({ item: l.item, qty: num(l.qty), price: num(l.price), cp: num(l.cp), ...(l.vn ? { vn: l.vn } : {}) }));
      if (!lines.length) return toast('لا توجد مواد في الفاتورة لمراجعتها', 1);
      const pay = val('pay'), party = val('party');
      const d = { ...inv, id: orig ? orig.id : '', no: orig ? orig.no : 'جديدة', created: orig ? orig.created : Date.now(), date: val('date'), pay, party, cur: inv.cur, rate: inv.cur === 'fx' ? rate() : '',
        discount: num(val('discount')), addition: num(val('addition')), addNote: val('addNote').trim(), note: val('note'), lines, ...(isSeller() && !orig ? { rep: myRep() } : {}) };
      // الحساب القديم: رصيد الزبون بلا هالفاتورة (ولا دفعتها)
      const pa = acc(party);
      let before = null;
      if (pa && !isWalkin(pa.id)) before = orig && orig.party === pa.id ? Receipt.balances(orig).before : partyBal(pa);
      await Receipt.loadLogo();
      const c = Receipt.build(d, { paid: pay === 'credit' ? toBase(val('payment')) : null, before });
      modal('👁 مراجعة الفاتورة' + (orig ? ' رقم ' + documentDisplayNo(orig) : ''), `<div class="rev-zoom">
          <button type="button" class="btn" data-z="out" aria-label="تصغير">➖</button>
          <input type="range" min="50" max="400" step="10" value="100" aria-label="حجم الصورة">
          <button type="button" class="btn" data-z="in" aria-label="تكبير">➕</button>
          <b class="rev-pct">100%</b><button type="button" class="btn" data-z="fit">↺</button>
        </div>
        <div class="rev-wrap"><img class="rev-img" alt="صورة الفاتورة" src="${c.toDataURL('image/png')}"></div>
        <p class="muted" style="margin:6px 0 0;text-align:center">كبّر وصغّر بإصبعين، أو بالأزرار في الأعلى</p>`);
      revZoom($('#dlg'));
    },
    inc: i => step(i, 1),
    dec: i => step(i, -1),
    rmLine: i => {
      const l = inv.lines[+i]; if (!l) return;
      const nm = db.items.find(x => x.id === l.item)?.name || 'هذه المادة';
      modal('🗑 حذف المادة', `<p style="margin:4px 0;font-size:16px">هل تريد حذف المادة <b>${esc(nm)}</b> من الفاتورة؟</p>`, {
        saveText: 'نعم', closeText: 'لا',
        onSave: () => { if (inv.lines[+i] === l) inv.lines.splice(+i, 1); draw(); },
      });
    },
    // ✏️ تعديل بطاقة المادة من جوّا الفاتورة — بلا ما نطلع منها ولا تضيع المواد
    editItem: i => {
      if (isSeller()) return toast('🔒 لا يمكن تعديل بطاقة المادة (والأسعار) في وضع البائع — اطلب من المدير تعديلها', 1);
      const l = inv.lines[+i], it = l && db.items.find(x => x.id === l.item); if (!it) return;
      const old = { sellPrice: num(it.sellPrice), buyPrice: num(it.buyPrice), consumerPrice: num(it.consumerPrice) };
      itemForm(it, null, () => {
        const pk = sideSale ? 'sellPrice' : 'buyPrice', pc = num(it[pk]) !== old[pk], cc = num(it.consumerPrice) !== old.consumerPrice;
        inv.lines.forEach(x => {
          if (x.item !== it.id) return;
          if (pc && num(it[pk])) x.price = toDoc(num(it[pk]));
          if (cc) x.cp = num(it.consumerPrice) ? toDoc(num(it.consumerPrice)) : '';
        });
        items.sort(byCode); draw(+i);
      });
    },
    newParty: () => newParty(($('.party-wrap .sx-in', view) || {}).value || ''),
    discard: () => { dropDraft(); leaveGuard = null; route(); },
    more: () => openMore($('#invMore', view).hidden),
    moreDone: () => openMore(false),
    // شاشة البيع على الكمبيوتر: نقدي/آجل بكبسة، الزبون من رأس السلة، وإضافة المادة بالضغط على صورتها
    payset: p => {
      const ps = $('[name=pay]', view); if (!ps || ps.value === p) return;
      if (p === 'credit' && sideSale && (!val('party') || isWalkin(val('party')))) {
        toast('البيع الآجل يحتاج اسم الزبون — اختره من القائمة', 1);
        return pickParty(() => { if (val('party') && !isWalkin(val('party')) && val('pay') !== 'credit') { ps.value = 'credit'; ps.dispatchEvent(new Event('change', { bubbles: true })); } });
      }
      ps.value = p; ps.dispatchEvent(new Event('change', { bubbles: true }));
    },
    custPick: () => {
      if (sideSale) return pickParty();
      const si = $('.party-wrap .sx-in', view) || $('[name=party]', view); if (si) { si.scrollIntoView({ block: 'center' }); si.focus(); }
    },
    tile: id => {
      const it = itemById(id); if (!it) return;
      scanIn.value = ''; sugg.hidden = true; addItem(it, '');
      // المؤشر بيرجع عالبحث: قارئ الباركود جاهز للمسحة الجاية
      if (!needParty() && !$('#dlg').open) { lineActAt = Date.now(); scanIn.focus({ preventScroll: true }); }
    },
    posCat: k => { posCat = k; posLim = 120; renderGrid(); },
    posMore: () => { posLim += 240; renderGrid(); },
    discGo: () => { const d = $('[name=discount]', view); if (d) { d.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => d.focus({ preventScroll: true }), 300); } },
    clearAll: () => { if (inv.lines.length && !confirm('تفريغ الفاتورة وحذف كل المواد التي فيها؟')) return; dropDraft(); inv.lines = []; leaveGuard = null; route(); },
    save: () => doSave(false),
    saveNew: () => doSave(true),
    savePrint: () => doSave(false, true),
    print: () => printDoc(invoiceHtml(orig)),
    wa: () => (isSeller() ? repWaAsk('invoices', orig) : waSendDoc('invoices', orig)),
    receipt: () => window.Receipt && Receipt.open(orig),
    del: async () => { if (!canSaveDocument()) return; if (!financialEditCurrent('invoices',id,editBaseline)) return; if (isSeller()) return toast('🔒 الحذف مسكّر بوضع البيّاع', 1); if (validCostPosting(orig) || db.invoices.some(d=>d.returnOf===orig.id) || db.vouchers.some(v=>validFxSettlement(v)?.invoiceId===orig.id)) return toast('لا يمكن حذف مستند بتكلفة مثبتة أو مرتبط بمرتجع؛ استخدم مستنداً تصحيحياً',1); if (!confirm('حذف الفاتورة نهائياً؟ سيتم عكس أثرها على الحسابات والمستودع.')) return; const remaining=db.invoices.filter(x=>x.id!==orig.id); try { checkFrozenInventoryChange({...db,invoices:remaining}); } catch(e) { return toast(e.message,1); } db.invoices = remaining; db.vouchers = db.vouchers.filter(v => v.inv !== orig.id); if (!(await saveConfirmed())) return; toast('تم الحذف'); leaveGuard = null; go('#/invoices'); },
  });
  // ما في طلعة من الفاتورة إلا بالحفظ أو الحذف (أو التراجع عن التعديلات على فاتورة محفوظة)
  leaveGuard = {
    dirty: () => {
      if (!document.body.contains(view) || !$('[name=date]', view)) return false;
      if (!orig) return inv.lines.some(l => l.item);
      const f = { date: val('date'), pay: val('pay'), cashAcc: val('cashAcc'), party: val('party'), cur: inv.cur, rate: val('rate'), discount: val('discount'), addition: val('addition'), addNote: val('addNote'), note: val('note'), payment: val('payment') };
      return sigOf(inv.lines, f) !== baseSig;
    },
    ask: target => {
      modal('⚠️ لم تُحفظ الفاتورة بعد', `<p style="margin:0;font-size:16px">${orig ? 'توجد تغييرات على هذه الفاتورة لم تُحفظ.' : 'لا يمكنك الخروج من الفاتورة قبل حفظها أو حذفها.'}</p>`, {
        extra: `<button type="button" class="btn pri" id="lvSave">💾 ${orig ? 'حفظ التعديلات' : 'حفظ'}</button>
          <button type="button" class="btn red" id="lvDel">${orig ? '↩️ تراجع عن التعديلات' : '🗑 حذف الفاتورة'}</button>`,
      });
      const d = $('#dlg');
      $('[data-close]:not(.x)', d).textContent = 'رجوع للفاتورة';
      $('#lvSave', d).onclick = () => { d.close(); doSave(false, false, target); };
      $('#lvDel', d).onclick = () => {
        if (!orig && !confirm('حذف الفاتورة وكل المواد التي فيها؟')) return;
        d.close(); dropDraft(); leaveGuard = null; go(target);
      };
    },
  };
  if (draftPay) payNow = draftPay;
  $('[name=payment]', view).value = payNow || '';
  toggles(); draw();

  /* ---- شاشة البيع على الكمبيوتر: شبكة المواد (صورة، اسم، سعر، كمية) + السلة على الجنب ---- */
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
  invMqFn = posMode;
  posMode();
  if (!ItemImg.loaded()) ItemImg.load().then(() => { if (view.contains(scanIn)) renderGrid(); });
  // على الكمبيوتر: أي كتابة (أو مسحة باركود) والمؤشر مش بخانة ← بتروح لخانة البحث
  const typeAny = e => {
    if (!view.contains(scanIn)) { if (invKeyFn === typeAny) invKeyFn = null; return; }
    if (!mqPos.matches || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ' || e.defaultPrevented) return;
    const t = e.target;
    if ((t && t.closest && t.closest('input, textarea, select, [contenteditable], dialog')) || document.querySelector('dialog[open]')) return;
    lineActAt = Date.now(); scanIn.focus({ preventScroll: true });
  };
  invKeyFn = typeAny;
  if (sideSale && !orig && needParty()) setTimeout(() => pickParty(), 60);
  scanIn.addEventListener('focus', () => { if (needParty()) { scanIn.blur(); pickParty(); } });
  // للأوامر الصوتية
  window.InvHook = {
    addSpoken: (t, raw) => {
      OrderPaste.reset();
      const line = OrderPaste.parseLine(t);
      if (!line || line.kind === 'pay') return toast('ما فهمت: ' + raw, 1);
      const ln = OrderPaste.asItem(line);
      const m = OrderPaste.best(ln, items.filter(it => !it.hidden));
      const add = it => { fromPaste({ party: '', lines: [{ item: it.id, qty: line.qty || 1 }], pay: payNow }); toast(`🎤 ${it.name} × ${fmt(line.qty || 1)}${m.it && !m.sure ? ' (تأكد منها)' : ''}`); };
      if (m.it && !m.weak) return add(m.it);
      Voice.askItem(ln, raw.replace(/\s*عدد.*$/, '')).then(it => it && add(it));
    },
    setParty: id => fromPaste({ party: id, lines: [], pay: payNow }),
    setPay: n => { payNow = n ? toDoc(n) : 0; showPay(); },
    setQty: q => {
      const l = inv.lines[inv.lines.length - 1]; // آخر سطر انضاف
      if (!l || !(q > 0)) return null;
      const base = l.item === lastId ? lastBase : 0;
      l.qty = base + q;
      const it = db.items.find(x => x.id === l.item);
      draw(inv.lines.indexOf(l)); if (it) { const ex = inv.lines.find(x => x !== l && x.item === l.item); noteAdd(it, ex ? inv.lines.indexOf(ex) + 1 : 0, l.qty); }
      return it && { name: it.name, base, total: l.qty };
    },
    setAdj: (k, v) => { $(`[name=${k}]`, view).value = v || ''; totals(); },
    save: () => doSave(false),
    undo: () => { inv.lines.pop(); draw(); },
  };
  if (window.Voice) Voice.invReady();
  if (window.Receipt) { Receipt.pill(); const w = Receipt.warm(); if (w) w.then(() => Receipt.pill()); }
};
