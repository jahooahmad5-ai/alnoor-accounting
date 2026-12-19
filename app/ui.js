'use strict';
// دفتر — أدوات الواجهة: خانات الإدخال، الجداول، النوافذ (modal)، القوائم المنسدلة مع الكيبورد، الطباعة، والبحث بقائمة الزباين
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

/* ------------------------- واجهة: أدوات ------------------------- */
function field(f, v) {
  v = v ?? '';
  const req = f.req ? 'required' : '';
  let inp;
  if (f.t === 'select') inp = `<select name="${f.k}" ${req}>${f.opts.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  else if (f.t === 'textarea') inp = `<textarea name="${f.k}" rows="2">${esc(v)}</textarea>`;
  else inp = `<input name="${f.k}" type="${f.t || 'text'}" value="${esc(v)}" ${f.t === 'number' ? 'step="any" inputmode="decimal"' : ''} ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${req}>`;
  return `<label class="fld ${f.full ? 'full' : ''}"><span>${esc(f.l)}</span>${inp}</label>`;
}
const fields = (arr, vals = {}) => `<div class="grid2">${arr.map(f => field(f, vals[f.k])).join('')}</div>`;
const optsHtml = (opts, v) => opts.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`).join('');
const head = (title, actions = '') => `<div class="ph"><h1>${title}</h1><div class="acts">${actions}</div></div>`;
const kpi = (l, v, c = '') => `<div class="kpi ${c}"><span>${l}</span><b>${v}</b></div>`;
// أيقونة من مجموعة أيقونات البرنامج (index.html) — ico('cart')
const ico = (n, c = '') => `<svg class="ic${c ? ' ' + c : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const table = (heads, rows, foot = '', cls = '') => `<div class="tbl"><table class="${cls}"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${heads.length}" class="empty">لا توجد بيانات</td></tr>`}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>`;
const typeCls = t => (INV_TYPES[t] ? t : ''); // نوع الفاتورة كـ class: بس من الأنواع المعروفة

function modal(title, body, { onSave, saveText = 'حفظ', closeText = 'إغلاق', extra = '' } = {}) {
  const d = $('#dlg');
  d.innerHTML = `<form class="dlg-form" novalidate><header><h3>${esc(title)}</h3><button type="button" class="x" data-close>✕</button></header>
    <div class="dlg-body">${body}</div>
    <footer>${onSave ? `<button class="btn pri">${saveText}</button>` : ''}${extra}<button type="button" class="btn" data-close>${closeText}</button></footer></form>`;
  const f = $('form', d);
  f.onsubmit = e => {
    e.preventDefault();
    if (!f.checkValidity()) { f.reportValidity(); return; }
    if (onSave && onSave(Object.fromEntries(new FormData(f)), f) !== false) d.close();
  };
  $$('[data-close]', d).forEach(b => (b.onclick = () => d.close()));
  d.showModal();
  fitDlg();
  return f;
}
/* ---- النوافذ والكيبورد ----
   الموبايل: الكيبورد بيصغّر المساحة الظاهرة (visualViewport) بس الصفحة بتضل بطولها، فالنافذة المتوسّطة بنص الصفحة كان
   ينزل جزء منها تحت الكيبورد وبيضيع آخر القائمة. هون منحسب المساحة الظاهرة فوق الكيبورد (--kb-t/--kb-h) ومنحط
   data-kb ← الـCSS بيطلّع النافذة لأول المساحة وبيحدّد طولها فيها، والقائمة بتتمرّر جوّاها (ما بيضل ولا خيار تحت الكيبورد) */
function fitDlg() {
  const d = document.getElementById('dlg'); if (!d) return;
  const vv = window.visualViewport, h = vv ? vv.height : innerHeight, t = vv ? vv.offsetTop : 0;
  if (!d.open || innerHeight - h < 100) { // مفتوحة بلا كيبورد: بتضل متوسّطة متل العادة
    if (d.hasAttribute('data-kb')) { d.removeAttribute('data-kb'); d.style.removeProperty('--kb-t'); d.style.removeProperty('--kb-h'); }
    return;
  }
  d.style.setProperty('--kb-t', Math.round(t) + 'px'); d.style.setProperty('--kb-h', Math.round(h) + 'px');
  d.setAttribute('data-kb', '');
  // الخانة يلي عم تكتب فيها لازم تضل ظاهرة بعد ما تصغّرت النافذة
  const a = document.activeElement;
  if (a && d.contains(a) && a.matches('input,textarea,select')) a.scrollIntoView({ block: 'nearest' });
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitDlg); visualViewport.addEventListener('scroll', fitDlg); }
addEventListener('resize', fitDlg);
// قائمة منسدلة تحت خانة بحث (مطلقة): ما بتنزل تحت الكيبورد ← طولها بيتحدّد بالمساحة الظاهرة فوقه
// (القياس بوحدات الشاشة والـmax-height بوحدات العنصر، فمنقسم على تكبير الخط A+ إذا كان شغّال).
// always=false: بنضيّق حدّ الـCSS بس إذا المساحة أقل منه (ما منكبّر القائمة)؛ always=true: الطول = المساحة المتاحة دايماً (اقتراحات المواد)
function fitDrop(list, min = 120, always = false) {
  if (!list || list.hidden || !list.isConnected) return;
  if (!always) list.style.maxHeight = '';
  const vv = window.visualViewport, bottom = vv ? vv.height + vv.offsetTop : innerHeight;
  const r = list.getBoundingClientRect(), z = list.offsetHeight ? r.height / list.offsetHeight : 1;
  const room = Math.max(min, (bottom - r.top - 8) / (z > 0.5 && z < 3 ? z : 1));
  if (always || !(parseFloat(getComputedStyle(list).maxHeight) <= room)) list.style.maxHeight = room + 'px';
}
// الخانة واطية والكيبورد مفتوح (ما بيضل مكان للقائمة تحتها): منطلّع الصفحة لفوق لتتّسع لـ3-4 خيارات على الأقل
function dropRoom(inp, need = 200) {
  const vv = window.visualViewport; if (!vv || innerHeight - vv.height < 100) return;
  const tb = document.querySelector('.top'), top = Math.max(tb && getComputedStyle(tb).display !== 'none' ? tb.offsetHeight + 6 : 0, vv.offsetTop + 6);
  const r = inp.getBoundingClientRect(), room = vv.offsetTop + vv.height - r.bottom - 12;
  const dy = Math.min(need - room, r.top - top); // ما منطلّع الخانة تحت الشريط العلوي
  if (dy > 4) window.scrollBy(0, dy);
}
function onAct(view, map) {
  view.onclick = e => {
    const b = e.target.closest('[data-act]');
    if (!b || !view.contains(b)) return;
    const fn = map[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b.dataset.id, b, e); }
  };
}
function printDoc(html) {
  const s = db.settings;
  $('#print').innerHTML = `<div class="pdoc"><div class="phead"><div><h2>${esc(s.company)}</h2><div>${esc(s.address)}</div><div>${esc(s.phone)}</div></div><div>تاريخ الطباعة: ${today()}</div></div>${html}</div>`;
  window.print();
}

/* ---- بحث بقائمة الزباين/الموردين: خانة بحث فوق كل قائمة «العميل/المورد» ---- */
function enhancePartySelect(sel) {
  if (sel.dataset.sx) return;
  sel.dataset.sx = '1';
  const box = document.createElement('div'); box.className = 'sx';
  box.innerHTML = '<input class="sx-in" type="search" placeholder="🔎 ابحث عن الاسم أو الهاتف" autocomplete="off" enterkeyhint="search"><div class="sx-list" hidden></div>';
  sel.parentNode.insertBefore(box, sel);
  const inp = box.firstChild, list = box.lastChild;
  let res = [];
  const choose = o => {
    sel.value = o.value;
    sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
    inp.value = ''; list.hidden = true; inp.blur(); toast('✓ ' + o.text);
  };
  const show = () => {
    const qn = normAr(inp.value); if (!qn) { list.hidden = true; return; }
    const ws = qn.split(/\s+/);
    res = [...sel.options].filter(o => o.value).map(o => {
      const a = acc(o.value) || {}, hay = normAr(o.text + ' ' + (a.phone || '') + ' ' + (a.code || ''));
      if (!ws.every(w => hay.includes(w))) return null;
      return [normAr(a.name || o.text).startsWith(qn) ? 0 : 1, o];
    }).filter(Boolean).sort((x, y) => x[0] - y[0]).slice(0, 30).map(x => x[1]);
    const exact = res.some(o => normAr(acc(o.value)?.name || '') === qn);
    list.innerHTML = res.map((o, i) => `<button type="button" data-i="${i}">${esc(o.text)}${acc(o.value)?.phone ? ` <small>${esc(acc(o.value).phone)}</small>` : ''}</button>`).join('')
      + (exact || isSeller() ? '' : `<button type="button" class="sx-add" data-add="1">➕ إضافة «${esc(inp.value.trim())}» ك${kindOf() === 'suppliers' ? 'مورد' : 'زبون'} جديد</button>`);
    list.hidden = false; list.scrollTop = 0; dropRoom(inp); fitDrop(list);
  };
  // الكيبورد طلع/نزل والقائمة ظاهرة: منعيد ضبط طولها (وبنبطّل المراقبة إذا الخانة انشالت من الصفحة)
  if (window.visualViewport) {
    const onVV = () => { if (!box.isConnected) return visualViewport.removeEventListener('resize', onVV); fitDrop(list); };
    visualViewport.addEventListener('resize', onVV);
  }
  inp.addEventListener('input', show);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (res[0]) choose(res[0]); else if (inp.value.trim()) addNew(); } });
  inp.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 150));
  list.addEventListener('mousedown', e => e.preventDefault());
  // زبون/مورد جديد من نفس المكان
  const kindOf = () => sel.dataset.kind || ([...sel.options].some(o => o.value && isUnder(o.value, 'suppliers')) ? 'suppliers' : 'customers');
  const addNew = () => {
    const name = inp.value.trim(); if (!name) return;
    if (isSeller()) return toast(NO_NEW_PARTY, 1);
    const parent = kindOf(), p = acc(parent); if (!p) return toast('لم يُعثر على حساب ' + (parent === 'suppliers' ? 'الموردين' : 'العملاء'), 1);
    const na = { id: uid(), code: nextCode(p), name, type: p.type, parent, group: false, phone: '', address: '', notes: '', aliases: [] };
    db.accounts.push(na); save();
    const o = new Option(na.code + ' - ' + na.name, na.id); sel.add(o);
    choose(o); toast(`✅ تمت إضافة ${parent === 'suppliers' ? 'المورد' : 'الزبون'}: ${name}`);
  };
  list.addEventListener('click', e => {
    if (e.target.closest('[data-add]')) return addNew();
    const b = e.target.closest('button[data-i]'); if (b) choose(res[+b.dataset.i]);
  });
}
new MutationObserver(() => document.querySelectorAll('select[name=party]:not([data-sx])').forEach(enhancePartySelect))
  .observe(document.body, { childList: true, subtree: true });
