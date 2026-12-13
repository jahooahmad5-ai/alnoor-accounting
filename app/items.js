'use strict';
// دفتر — المواد والمستودع والباركود ومجموعات المواد
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

/* ------------------------- المواد والمستودع ------------------------- */
/* ---------- الباركود ---------- */
const parseCodes = txt => [...new Set(String(txt || '').split(/[\n,،;\s]+/).map(x => x.trim()).filter(Boolean))];
const itemCodes = i => [i.code, ...(i.barcodes || []), ...Object.keys(i.vcodes || {})].filter(Boolean);
// باركود خاص بنوع تحت البند (vcodes: {باركود: اسم النوع}) ← اسم النوع، وإلا ''
const codeVariant = (it, c) => (it && it.vcodes && Object.prototype.hasOwnProperty.call(it.vcodes, c) ? it.vcodes[c] : '');
// خانة «الأنواع»: كل سطر «اسم النوع» أو «اسم النوع = باركود» (أو أكتر من باركود)
const variantsText = it => (it.variants || []).map(v => { const cs = Object.keys(it.vcodes || {}).filter(c => it.vcodes[c] === v); return cs.length ? `${v} = ${cs.join(' ')}` : v; }).join('\n');
const parseVariants = txt => {
  const variants = [], vcodes = {};
  String(txt || '').split(/\n+/).forEach(ln => {
    const [nm, ...rest] = ln.split('='); const v = nm.trim(); if (!v) return;
    if (!variants.includes(v)) variants.push(v);
    parseCodes(rest.join('=')).forEach(c => { vcodes[c] = v; });
  });
  return { variants, vcodes };
};
// اسم المادة بالفاتورة: اسم البند + النوع الحقيقي إذا مختار — «بسكوت 1000 (ويفر شوكولا)»
const lineName = (l, it) => ((it && it.name) || '') + (l && l.vn ? ` (${l.vn})` : '');
const findByCode = c => { c = String(c || '').trim(); return c ? db.items.find(i => itemCodes(i).includes(c)) : null; };
const canScan = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
/* مسح باركود بكاميرا الموبايل (Chrome على أندرويد) */
async function scanBarcode(onCode) {
  if (!canScan()) return toast('المسح بالكاميرا غير مدعوم على هذا المتصفح — استخدم Chrome على أندرويد أو قارئ باركود', 1);
  let d = document.getElementById('scanDlg');
  if (!d) { d = document.createElement('dialog'); d.id = 'scanDlg'; document.body.appendChild(d); }
  d.innerHTML = `<div class="dlg-form"><header><h3>📷 امسح الباركود</h3><button type="button" class="x" id="scanX">✕</button></header>
    <div class="dlg-body" style="padding:0;position:relative;background:#000"><video id="scanV" playsinline muted style="width:100%;display:block;max-height:60vh;object-fit:cover"></video>
    <div style="position:absolute;inset:35% 10%;border:3px solid #14b8a6;border-radius:12px;pointer-events:none"></div></div>
    <footer><span class="muted">وجّه الكاميرا على الباركود</span></footer></div>`;
  let stream = null, timer = null, done = false;
  const stop = () => { done = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); if (d.open) d.close(); };
  d.onclose = stop; $('#scanX', d).onclick = stop;
  if (d.open) d.close();
  d.showModal();
  // إذا الكاميرا ما فتحت: منكتب السبب جوّا نافذة المسح نفسها (مش رسالة بتنخفى ورا النوافذ)
  const fail = (why, how) => {
    done = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop());
    $('.dlg-body', d).outerHTML = `<div class="dlg-body" style="text-align:center;padding:18px"><p style="font-size:17px;margin:0 0 8px">⚠️ ${esc(why)}</p><p class="muted" style="margin:0;white-space:pre-line">${esc(how)}</p></div>`;
    $('footer', d).innerHTML = '<button type="button" class="btn" id="scanOk">حسناً</button>';
    $('#scanOk', d).onclick = () => d.close();
  };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const v = $('#scanV', d); v.srcObject = stream; await v.play();
    let formats; try { formats = await BarcodeDetector.getSupportedFormats(); } catch (e) { /* */ }
    const det = new BarcodeDetector(formats && formats.length ? { formats } : undefined);
    const tick = async () => {
      if (done) return;
      try {
        const r = await det.detect(v);
        if (r.length && r[0].rawValue) { const code = r[0].rawValue.trim(); stop(); navigator.vibrate?.(80); onCode(code); return; }
      } catch (e) { /* */ }
      timer = setTimeout(tick, 250);
    };
    tick();
  } catch (e) {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') fail('البرنامج غير مسموح له باستخدام الكاميرا', 'اسمح باستخدام الكاميرا: اضغط على 🔒 أو ⓘ بجانب العنوان في الأعلى (أو من إعدادات الجهاز ← التطبيقات ← Chrome ← الأذونات ← الكاميرا)، ثم أعد المحاولة.\nأو امسح الباركود بقارئ الباركود، أو اكتبه يدوياً.');
    else if (n === 'NotReadableError' || n === 'AbortError') fail('الكاميرا مشغولة', 'أغلق أي برنامج آخر يستخدم الكاميرا ثم أعد المحاولة.');
    else if (n === 'NotFoundError' || n === 'OverconstrainedError') fail('لم يُعثر على كاميرا في الجهاز', 'اكتب الباركود بإيدك أو استعمل قارئ الباركود.');
    else fail('ما قدرت افتح الكاميرا', String((e && e.message) || n || ''));
  }
}

function nextItemCode() { const m = db.items.reduce((x, i) => Math.max(x, parseInt(i.code, 10) || 0), 0); return String(m + 1).padStart(3, '0'); }
/* ---------- صور المواد ----------
   محفوظة على هذا الجهاز بس (بقاعدة المتصفح IndexedDB بمفتاح img:رقم المادة) — ما بتنزامن مع السحابة ولا بتكبّر ملف البيانات.
   الصورة بتتصغّر لـ 320 بكسل قبل الحفظ. المادة بلا صورة: أول حرف من اسمها على لون ثابت إلها */
const ItemImg = (() => {
  const map = new Map(); let ready = null, done = false;
  const load = () => ready || (ready = (window.Store ? Store.keys('img:') : Promise.resolve([]))
    .then(ks => Promise.all(ks.map(k => Store.get(k).then(v => { if (v) map.set(k.slice(4), v); }))))
    .catch(() => {}).then(() => { done = true; }));
  const shrink = file => new Promise((res, rej) => {
    if (!file || !/^image\//.test(file.type || '')) return rej(new Error('type'));
    const r = new FileReader();
    r.onerror = rej;
    r.onload = () => {
      const im = new Image();
      im.onerror = rej;
      im.onload = () => {
        const S = 320, k = Math.min(1, S / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      im.src = r.result;
    };
    r.readAsDataURL(file);
  });
  return {
    load, shrink,
    loaded: () => done,
    get: id => map.get(id) || '',
    set: (id, url) => {
      if (url) { map.set(id, url); return window.Store ? Store.put('img:' + id, url).catch(() => toast('تعذّر حفظ الصورة على هذا الجهاز', 1)) : Promise.resolve(); }
      map.delete(id); return window.Store ? Store.del('img:' + id).catch(() => {}) : Promise.resolve();
    },
  };
})();
ItemImg.load(); // التخزين بيكون جاهز قبل ما تنحمّل ملفات البرنامج (Store.start)
// صورة المادة: الصورة إذا موجودة، وإلا أول حرف من اسمها (بلا «ال») على لون ثابت من 8 ألوان
const itAv = it => {
  const nm = String((it && it.name) || '').trim().replace(/^ال(?=\S{2})/, '');
  let h = 0; for (const ch of nm) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { cls: 'av' + (h % 8), l: (nm.match(/[\p{L}\p{N}]/u) || ['؟'])[0].toUpperCase(), img: it && it.id ? ItemImg.get(it.id) : '' };
};
const itAvHtml = (it, cls) => { const a = itAv(it); return a.img ? `<span class="${cls}"><img src="${a.img}" alt="" loading="lazy"></span>` : `<span class="${cls} ${a.cls}" data-l="${esc(a.l)}" aria-hidden="true"></span>`; };
/* ------------------------- مجموعات المواد (رئيسية ← فرعية) ------------------------- */
const grp = id => db.groups.find(g => g.id === id);
const grpKids = id => db.groups.filter(g => (g.parent || null) === (id || null)).sort(byCode);
const grpDesc = id => { const out = [id]; grpKids(id).forEach(k => out.push(...grpDesc(k.id))); return out; };
const grpTree = () => { const out = []; const walk = (p, d) => grpKids(p).forEach(g => { out.push({ g, d }); walk(g.id, d + 1); }); walk(null, 0); return out; };
const grpPath = id => { const p = []; let g = grp(id), n = 0; while (g && n++ < 20) { p.unshift(g.name); g = grp(g.parent); } return p.join(' › '); };
const grpOpts = (empty = '— بدون مجموعة —') => [['', empty], ...grpTree().map(({ g, d }) => [g.id, '   '.repeat(d) + (d ? '↳ ' : '') + g.code + ' ' + g.name])];
const grpItems = id => { const ids = new Set(grpDesc(id)); return db.items.filter(i => ids.has(i.group)); };
function nextGrpCode(parentId) {
  const p = grp(parentId), prefix = p ? p.code : '', w = p ? 2 : 3;
  let max = 0;
  grpKids(parentId).forEach(s => { if (s.code.startsWith(prefix)) { const n = parseInt(s.code.slice(prefix.length), 10) || 0; if (n > max) max = n; } });
  return prefix + String(max + 1).padStart(w, '0');
}
function groupForm(g, parentId) {
  const parent = g ? g.parent : parentId;
  const banned = g ? new Set(grpDesc(g.id)) : new Set();
  const pOpts = grpOpts('— مجموعة رئيسية —').filter(([id]) => !banned.has(id));
  modal(g ? 'تعديل مجموعة' : (parent ? `مجموعة فرعية تحت: ${grp(parent).name}` : 'مجموعة رئيسية جديدة'),
    fields([{ k: 'code', l: 'الرمز' }, { k: 'name', l: 'اسم المجموعة', req: 1 }, { k: 'parent', l: 'تتبع لـ', t: 'select', opts: pOpts, full: 1 }],
      g || { code: nextGrpCode(parent), parent: parent || '' }), {
    onSave: d => {
      const code = (d.code || '').trim() || nextGrpCode(d.parent || null);
      if (db.groups.some(x => x.code === code && x !== g)) { toast('رمز المجموعة مستخدم مسبقاً', 1); return false; }
      const o = { code, name: d.name.trim(), parent: d.parent || null };
      if (g) Object.assign(g, o); else db.groups.push({ id: uid(), ...o });
      save(); toast('تم الحفظ'); route();
    },
  });
}
const groupsOpen = new Set();
V.groups = (id, q, view) => {
  const card = (g, d) => {
    const kids = grpKids(g.id), direct = db.items.filter(i => i.group === g.id).length, all = grpItems(g.id).length, open = groupsOpen.has(g.id);
    return `<div class="g-card ${d ? 'sub' : ''}" style="margin-inline-start:${d * 14}px">
      <button class="g-tog" data-act="tog" data-id="${g.id}" ${kids.length ? '' : 'style="visibility:hidden"'}>${open ? '▴' : '▾'}</button>
      <div class="g-main" data-act="items" data-id="${g.id}">
        <div><span class="g-code">${esc(g.code)}</span> <b>${esc(g.name)}</b></div>
        <small>المواد ${all}${all !== direct ? ` (مباشرة ${direct})` : ''}${kids.length ? ` · المجموعات الفرعية ${kids.length}` : ''}</small>
      </div>
      <button class="g-menu" data-act="menu" data-id="${g.id}" aria-label="خيارات">⋮</button>
    </div>${open ? kids.map(k => card(k, d + 1)).join('') : ''}`;
  };
  const roots = grpKids(null), none = db.items.filter(i => !i.group || !grp(i.group)).length;
  view.innerHTML = head('مجموعات المواد', `<a class="btn" href="#/items">📦 المواد</a>`) + `
    <div class="g-list">${roots.length ? roots.map(g => card(g, 0)).join('') : `<div class="empty card">لا توجد مجموعات بعد. أنشئ مجموعة رئيسية (مثلاً اسم الشركة أو نوع البضاعة)، ثم أضف تحتها مجموعات فرعية.</div>`}
    ${none ? `<div class="g-card none"><span class="g-tog" style="visibility:hidden">▾</span><div class="g-main" data-act="items" data-id="none"><b>مواد بدون مجموعة</b><small>المواد ${none}</small></div></div>` : ''}</div>
    <button class="fab" data-act="new">＋ إنشاء</button>`;
  onAct(view, {
    tog: id => { groupsOpen.has(id) ? groupsOpen.delete(id) : groupsOpen.add(id); route(); },
    items: id => go('#/items?g=' + id),
    new: () => groupForm(null, null),
    menu: id => {
      const g = grp(id);
      const f = modal(`${g.code} ${g.name}`, `<div class="menu-list">
        <button type="button" class="btn" data-m="items">📦 عرض المواد</button>
        <button type="button" class="btn" data-m="addItem">＋ مادة جديدة في هذه المجموعة</button>
        <button type="button" class="btn" data-m="sub">📂 مجموعة فرعية جديدة</button>
        <button type="button" class="btn" data-m="edit">✏️ تعديل</button>
        <button type="button" class="btn red" data-m="del">🗑 حذف</button></div>`);
      f.onclick = e => {
        const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
        $('#dlg').close();
        if (m === 'items') go('#/items?g=' + id);
        else if (m === 'addItem') itemForm(null, id);
        else if (m === 'sub') { groupsOpen.add(id); groupForm(null, id); }
        else if (m === 'edit') groupForm(g);
        else if (m === 'del') {
          if (grpKids(id).length) return toast('احذف المجموعات الفرعية أولاً', 1);
          if (db.items.some(i => i.group === id)) return toast('لا يمكن الحذف: يوجد مواد بهذه المجموعة — انقلها لمجموعة أخرى أولاً', 1);
          if (!confirm(`حذف المجموعة "${g.name}"؟`)) return;
          db.groups = db.groups.filter(x => x !== g); save(); route();
        }
      };
    },
  });
};

/* «بسكوت 1000 12ق» ← «بسكوت 10 12ق»: يقسم الأرقام الكبيرة المدوّرة بالاسم، وما بيلمس التعبئة والأوزان (400 مل، 12ق) */
function zeroName(name, f) {
  const unit = /^\s*(?:مل|ملل|مليلتر|غ|غرام|غم|جرام|كغ|كغم|كيلو|كيلوغرام|ل|لتر|ليتر|ق|قطعه|قطعة|حبه|حبة|سم|م|g|gr|kg|ml|l|cm|%)(?![\u0600-\u06FF\w])/i;
  return String(name).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\d+/g, (m, off, str) => {
    const n = +m;
    if (n < f || n % f) return m;
    if (unit.test(str.slice(off + m.length))) return m;
    return String(n / f);
  });
}
function itemForm(it, defGroup, after) {
  const fl = [
    { k: 'code', l: 'رمز المادة' }, { k: 'name', l: 'اسم المادة', req: 1 },
    { k: 'barcodes', l: 'الباركودات (كل باركود بسطر — يمكن إضافة أكثر من باركود)', t: 'textarea', full: 1 },
    { k: 'variants', l: 'الأنواع ضمن هذا البند (الاسم الفعلي الذي يظهر في الفاتورة — كل نوع في سطر، ولباركود النوع: ويفر شوكولا = 6291234567890)', t: 'textarea', full: 1 },
    { k: 'group', l: 'المجموعة', t: 'select', opts: grpOpts(), full: 1 },
    { k: 'unit', l: 'الوحدة', ph: 'قطعة، كيلو، علبة…' }, { k: 'minQty', l: 'الحد الأدنى للتنبيه', t: 'number' },
    { k: 'buyPrice', l: 'سعر الشراء', t: 'number' }, { k: 'sellPrice', l: 'سعر المبيع', t: 'number' },
    { k: 'consumerPrice', l: 'سعر المستهلك', t: 'number', full: 1 },
    { k: 'openQty', l: 'كمية أول المدة', t: 'number' }, { k: 'openCost', l: 'كلفة الوحدة أول المدة', t: 'number' },
    { k: 'aliases', l: 'أسماء أخرى (كما تُكتب في طلبيات واتساب — كل اسم في سطر)', t: 'textarea', full: 1 },
  ];
  const vals = it ? { ...it, barcodes: (it.barcodes || []).join('\n'), aliases: (it.aliases || []).join('\n'), variants: variantsText(it) } : { code: nextItemCode(), unit: 'قطعة', group: defGroup && defGroup !== 'none' ? defGroup : '' };
  // صورة المادة (اختيارية): undefined = ما تغيّرت، '' = انحذفت، أو الصورة الجديدة
  let imgNew;
  const imgFld = `<div class="img-fld">${itAvHtml(it || { name: '' }, 'img-pv')}<div><b>صورة المادة <small>(اختيارية)</small></b><small>تظهر في شاشة البيع، وتُحفظ على هذا الجهاز فقط</small>
    <span class="img-btns"><label class="btn sm">${ico('image')} ${it && ItemImg.get(it.id) ? 'تغيير الصورة' : 'اختيار صورة'}<input type="file" accept="image/*" id="imgIn" hidden></label>
    <button type="button" class="btn sm red" id="imgDel"${it && ItemImg.get(it.id) ? '' : ' hidden'}>${ico('trash')} حذف</button></span></div></div>`;
  const f = modal(it ? 'تعديل مادة' : 'مادة جديدة', imgFld + fields(fl, vals) +
    (canScan() ? `<button type="button" class="btn" id="bcScan" style="margin-top:8px">📷 إضافة باركود بالكاميرا</button>` : '') +
    `<p class="muted" style="font-size:13px;margin:8px 0 0">بقارئ الباركود: اضغط داخل خانة الباركودات وامسح، كل مسحة بسطر جديد.</p>`, {
    onSave: d => {
      const code = (d.code || '').trim();
      const barcodes = parseCodes(d.barcodes).filter(b => b !== code);
      const { variants, vcodes } = parseVariants(d.variants);
      for (const c of [code, ...barcodes, ...Object.keys(vcodes)]) {
        if (!c) continue;
        const other = db.items.find(x => x !== it && itemCodes(x).includes(c));
        if (other) { toast(`الرمز/الباركود ${c} مستخدم للمادة: ${other.name}${codeVariant(other, c) ? ` (${codeVariant(other, c)})` : ''}`, 1); return false; }
        if ((c === code || barcodes.includes(c)) && vcodes[c]) { toast(`الباركود ${c} مستخدم للمادة وللنوع «${vcodes[c]}» معاً — اجعله في مكان واحد`, 1); return false; }
      }
      const aliases = String(d.aliases || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
      const aliasKeys = window.OrderPaste ? [...new Set(aliases.map(OrderPaste.keyOfText).filter(Boolean))] : [];
      const o = { code, barcodes, aliases, aliasKeys, variants, vcodes, group: d.group || null, name: d.name.trim(), unit: d.unit.trim(), minQty: num(d.minQty), buyPrice: num(d.buyPrice), sellPrice: num(d.sellPrice), consumerPrice: num(d.consumerPrice), openQty: num(d.openQty), openCost: num(d.openCost) };
      // سعر الشراء: إذا كتبته إنت (مادة جديدة، أو غيّرته) ← حقيقي؛ وإذا ما لمسته بيضل متل ما كان
      if (o.buyPrice && (!it || o.buyPrice !== num(it.buyPrice))) { o.buyOk = 1; o.autoBuy = 0; }
      fillPrices(o);
      if (priceBad(o.sellPrice, o.buyPrice)) { toast(priceBadMsg('', o.sellPrice, o.buyPrice), 1); return false; }
      if (it) {
        try {
          if (itemAccountingChange(it,o) && !confirm('هذا التعديل يغيّر تكلفة مبيعات تقديرية سابقة وأرباحها. راجع الفترة قبل المتابعة. هل تريد المتابعة؟')) return false;
        } catch(e) { toast(e.message,1); return false; }
      }
      if (it && num(it.sellPrice) !== o.sellPrice) o.sellAt = Date.now(); // وقت تعديل سعر المبيع (لتنبيه «السعر ما تعدّل» عند الزباين)
      const nid = it ? it.id : uid();
      if (it) Object.assign(it, o); else db.items.push({ id: nid, ...o });
      if (imgNew !== undefined) ItemImg.set(nid, imgNew);
      save(); toast('تم الحفظ');
      if (after) after(it); else route();
    },
  });
  // تحت كل سعر: نفس السعر بالعملة القديمة — بيتحدّث وإنت عم تكتب
  if (oldOn()) ['buyPrice', 'sellPrice', 'consumerPrice', 'openCost'].forEach(k => {
    const inp = $(`[name=${k}]`, f); if (!inp) return;
    const h = document.createElement('div'); h.className = 'amt-old'; inp.closest('.fld').appendChild(h);
    const upd = () => { const v = num(inp.value); h.textContent = v ? `بالعملة القديمة: ${oldAmt(v)}` : ''; };
    inp.addEventListener('input', upd); upd();
  });
  {
    const pv = $('.img-pv', f), inp = $('#imgIn', f), del = $('#imgDel', f);
    const show = url => {
      if (url) { pv.className = 'img-pv'; pv.removeAttribute('data-l'); pv.innerHTML = `<img src="${url}" alt="">`; }
      else { const a = itAv({ name: ($('[name=name]', f) || {}).value || (it && it.name) || '' }); pv.className = 'img-pv ' + a.cls; pv.dataset.l = a.l; pv.innerHTML = ''; }
      del.hidden = !url;
    };
    inp.onchange = () => {
      const file = inp.files && inp.files[0]; inp.value = '';
      if (file) ItemImg.shrink(file).then(url => { imgNew = url; show(url); }).catch(() => toast('تعذّرت قراءة الصورة — اختر صورة بصيغة JPG أو PNG', 1));
    };
    del.onclick = () => { imgNew = ''; show(''); };
    // المادة بلا صورة: الحرف بيتغيّر مع الاسم وإنت عم تكتبه
    const ni = $('[name=name]', f); if (ni) ni.addEventListener('input', () => { if (!pv.querySelector('img')) show(''); });
  }
  const ta = $('[name=barcodes]', f);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ta.value = ta.value.replace(/\s*$/, '') + '\n'; } });
  const sb = $('#bcScan', f);
  if (sb) { sb.style.gridColumn = '1 / -1'; sb.style.marginTop = '0'; ta.closest('.fld').after(sb); } // زر الكاميرا تحت خانة الباركود (فوق، تحت الاسم)
  if (sb) sb.onclick = () => scanBarcode(c => { const cur = parseCodes(ta.value); if (!cur.includes(c)) ta.value = [...cur, c].join('\n'); toast('تمت إضافة الباركود ' + c); });
  // 📷 باركود لنوع: بتكبس على سطر النوع بخانة «الأنواع» وبعدين على هالزر
  const vt = $('[name=variants]', f);
  if (vt && canScan()) {
    const vb = document.createElement('button'); vb.type = 'button'; vb.className = 'btn'; vb.id = 'vcScan'; vb.style.gridColumn = '1 / -1';
    vb.textContent = '📷 باركود للنوع (اضغط على سطر النوع أولاً)'; vt.closest('.fld').after(vb);
    let caret = 0; const keep = () => { caret = vt.selectionStart || 0; };
    vt.addEventListener('keyup', keep); vt.addEventListener('click', keep); vt.addEventListener('blur', keep);
    vb.onclick = () => {
      const lines = vt.value.split('\n'); let pos = 0, li = lines.length - 1;
      for (let i = 0; i < lines.length; i++) { if (caret <= pos + lines[i].length) { li = i; break; } pos += lines[i].length + 1; }
      const nm = (lines[li] || '').split('=')[0].trim();
      if (!nm) return toast('اكتب اسم النوع واضغط على سطره، ثم امسح باركوده', 1);
      scanBarcode(c => {
        const L = vt.value.split('\n'), [a, ...r] = L[li].split('='), cs = parseCodes(r.join('='));
        if (!cs.includes(c)) cs.push(c);
        L[li] = `${a.trim()} = ${cs.join(' ')}`; vt.value = L.join('\n');
        toast(`تمت إضافة الباركود ${c} للنوع: ${a.trim()}`);
      });
    };
  }
}
// المواد اللي كميتها تحت الصفر (انباعت أكتر من اللي انشرى): الكمية الناقصة، سعر الشراء، وتاريخ أول مبيع
function negItems() {
  const st = engine().stock, first = {};
  db.invoices.forEach(i => { if (i.type === 'sale') i.lines.forEach(l => { if (!first[l.item] || i.date < first[l.item]) first[l.item] = i.date; }); });
  return [...db.items].sort(byCode).map(it => {
    const s = st[it.id], qty = r2(-(s ? s.qty : num(it.openQty)));
    const price = num(it.buyPrice) || r2(s?.avg || 0) || r2(num(it.sellPrice) * AUTO_BUY);
    return { it, qty, price, first: first[it.id] || '' };
  }).filter(x => x.qty > 0);
}
V.items = (id, q, view) => {
  const st = engine().stock, valuation=inventoryBookReview();
  const gf = q.g || '';
  // المواد المهملة: ما بتطلع بقائمة المواد (ولا بالبحث بالفاتورة) — بتنشاف من «🙈 المواد المهملة»
  const showHid = q.h === '1', nHid = db.items.filter(i => i.hidden).length;
  let list = [...db.items].sort(byCode).filter(i => !!i.hidden === showHid);
  if (gf === 'none') list = list.filter(i => !i.group || !grp(i.group));
  else if (gf) { const ids = new Set(grpDesc(gf)); list = list.filter(i => ids.has(i.group)); }
  let tv = 0;
  const rows = list.map(i => {
    const s = st[i.id] || { qty: num(i.openQty), avg: num(i.openCost) }, v = valuation.byItem[i.id]||0; tv += v;
    const low = num(i.minQty) > 0 && s.qty <= num(i.minQty);
    const bcs = i.barcodes || [], gp = i.group && grp(i.group) ? grpPath(i.group) : '';
    return `<tr data-name="${esc(normAr(itemCodes(i).join(' ') + ' ' + i.name + ' ' + gp))}"><td class="n"><label class="sel-ck"><input type="checkbox" data-sel="${i.id}"><span>${esc(i.code)}</span></label></td><td><div class="it-cell">${itAvHtml(i, 'it-av')}<div><span class="it-name" data-act="edit" data-id="${i.id}">${esc(i.name)} <button type="button" class="mini it-ed" data-act="edit" data-id="${i.id}" aria-label="تعديل">✏️</button></span>${gp ? `<br><small class="muted">📂 ${esc(gp)}</small>` : ''}${bcs.length ? `<br><small class="muted">▮▯▮ ${bcs.length === 1 ? esc(bcs[0]) : bcs.length + ' باركود'}</small>` : ''}</div></div></td><td>${esc(i.unit || '')}</td>
      <td class="n">${low ? `<span class="badge low">${fmt(s.qty)}</span>` : fmt(s.qty)}</td><td class="n">${fmt(s.avg)}</td><td class="n">${fmt(v)}</td><td class="n">${fmt(i.sellPrice)}${oldOn() && i.sellPrice ? `<br><small class="muted">${oldAmt(i.sellPrice)} قديم</small>` : ''}</td><td class="n">${i.consumerPrice ? fmt(i.consumerPrice) + (oldOn() ? `<br><small class="muted">${oldAmt(i.consumerPrice)} قديم</small>` : '') : ''}</td>
      <td class="ac"><a class="mini" href="#/report/itemcard?item=${i.id}">الحركة</a><button class="mini" data-act="edit" data-id="${i.id}">تعديل</button>${showHid ? `<button class="mini" data-act="unhide" data-id="${i.id}">↩️ رجّعها</button>` : ''}<button class="mini red" data-act="del" data-id="${i.id}">حذف</button></td></tr>`;
  }).join('');
  const gOpts = [['', '📂 كل المجموعات'], ...grpOpts().slice(1), ['none', '— مواد بدون مجموعة —']];
  view.innerHTML = head(showHid ? '🙈 المواد المهملة' : gf && gf !== 'none' && grp(gf) ? `المواد: ${esc(grpPath(gf))}` : 'المواد والمستودع',
    showHid ? `<a class="btn" href="#/items">رجوع للمواد</a>` : `${nHid ? `<a class="btn" href="#/items?h=1">🙈 المواد المهملة (${nHid})</a>` : ''}${negItems().length ? `<a class="btn" href="#/invoice/new?type=purchase&neg=1">🛒 شراء المواد السالبة (${negItems().length})</a>` : ''}<a class="btn" href="#/groups">📂 المجموعات</a><button class="btn" data-act="import">📥 استيراد Excel</button><button class="btn pri" data-act="add">+ مادة جديدة</button>`) + `
    <div class="card"><div class="filters" style="margin-bottom:10px"><select id="gf" style="flex:1;min-width:160px">${optsHtml(gOpts, gf)}</select>
    <input class="search" id="q" placeholder="🔎 بحث بالاسم أو الرمز أو الباركود" style="flex:2;min-width:180px"></div>
    ${showHid ? '<p class="muted" style="margin-top:0">هذه المواد لا تظهر في قائمة المواد ولا في البحث داخل الفاتورة (بالباركود فقط)، وتبقى حساباتها القديمة كما هي.</p>' : ''}
    ${table([`<label class="sel-ck"><input type="checkbox" id="selAll"><span>الرمز</span></label>`, 'المادة', 'الوحدة', 'الكمية', 'متوسط الكلفة', 'القيمة الدفترية للمخزون', 'سعر المبيع', 'سعر المستهلك', ''], rows,
      `<tr><td colspan="5">إجمالي القيمة الدفترية للمخزون (${list.length} مادة)</td><td class="n">${fmt(tv)}</td><td colspan="3"></td></tr>`)}</div>
    <div class="sel-bar" id="selBar" hidden><b id="selN"></b>
      ${showHid ? '<button class="btn" data-act="selUnhide">↩️ رجّعهن</button>' : '<button class="btn" data-act="selHide">🙈 إهمال</button>'}
      <button class="btn red" data-act="selDel">🗑 حذف</button><button class="btn" data-act="selNone">✕</button></div>`;
  // التحديد: كل مادة إلها مربّع، و«الكل» بيحدد المواد الظاهرة بس (بعد البحث)
  const picked = () => $$('[data-sel]:checked', view).map(c => c.dataset.sel);
  const selUpd = () => { const n = picked().length; $('#selBar', view).hidden = !n; $('#selN', view).textContent = `${n} مادة محددة`; };
  view.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.sel) selUpd(); });
  $('#selAll', view).onchange = e => { $$('tbody tr[data-name]', view).forEach(tr => { if (tr.style.display !== 'none') $('[data-sel]', tr).checked = e.target.checked; }); selUpd(); };
  const setHidden = (ids, h) => {
    db.items.forEach(i => { if (ids.includes(i.id)) { if (h) i.hidden = true; else delete i.hidden; } });
    save(); toast(h ? `🙈 نُقلت ${ids.length} مادة إلى المهملة` : `↩️ أُعيدت ${ids.length} مادة إلى قائمة المواد`); route();
  };
  $('#q', view).oninput = e => { const s = normAr(e.target.value); $$('tbody tr[data-name]', view).forEach(tr => (tr.style.display = tr.dataset.name.includes(s) ? '' : 'none')); };
  $('#gf', view).onchange = e => go('#/items' + (e.target.value ? '?g=' + e.target.value : ''));
  onAct(view, {
    add: () => itemForm(null, gf),
    import: () => window.ItemImport && ItemImport.open(),
    edit: id => itemForm(db.items.find(i => i.id === id)),
    del: id => {
      if (db.invoices.some(inv => inv.lines.some(l => l.item === id))) return toast('لا يمكن حذف مادة مستخدمة في فواتير — يمكنك نقلها إلى المهملة 🙈', 1);
      if (!confirm('حذف المادة؟')) return;
      db.items = db.items.filter(i => i.id !== id); if (ItemImg.get(id)) ItemImg.set(id, ''); save(); route();
    },
    unhide: id => setHidden([id], false),
    selNone: () => { $$('[data-sel]', view).forEach(c => (c.checked = false)); $('#selAll', view).checked = false; selUpd(); },
    selHide: () => setHidden(picked(), true),
    selUnhide: () => setHidden(picked(), false),
    selDel: () => {
      const ids = picked(); if (!ids.length) return;
      // المواد اللي إلها فواتير ما بتنحذف (بتخرب الحسابات) — بنعرض نحطها بالمهملة بدالها
      const used = new Set(); db.invoices.forEach(inv => inv.lines.forEach(l => used.add(l.item)));
      const free = ids.filter(id => !used.has(id)), busy = ids.filter(id => used.has(id));
      if (free.length && !confirm(`حذف ${free.length} مادة نهائياً؟${busy.length ? `\n(${busy.length} مادة لها فواتير لن تُحذف)` : ''}`)) return;
      if (free.length) { db.items = db.items.filter(i => !free.includes(i.id)); free.forEach(id => { if (ItemImg.get(id)) ItemImg.set(id, ''); }); save(); toast(`🗑 حُذفت ${free.length} مادة`); }
      if (busy.length && !showHid && confirm(`${busy.length} مادة لها فواتير ولا يمكن حذفها (لأن ذلك يُفسد الحسابات).\nهل تريد نقلها إلى المهملة؟ (لن تظهر بعد ذلك في قائمة المواد)`)) return setHidden(busy, true);
      if (busy.length && (showHid || !free.length)) toast(`${busy.length} مادة لها فواتير لم تُحذف`, 1);
      route();
    },
  });
};
