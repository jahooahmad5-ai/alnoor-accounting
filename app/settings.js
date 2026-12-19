'use strict';
// دفتر — الإعدادات، التبويب الواحد، مساحة التخزين، ولوحة صاحب البرنامج (اشتراكات المحلات)
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

/* ------------------------- الإعدادات ------------------------- */
V.settings = (id, q, view) => {
  const s = db.settings;
  view.innerHTML = head('الإعدادات') + `
  <form class="card" id="sf"><h3>بيانات المنشأة</h3>
    ${fields([
      { k: 'company', l: 'اسم المنشأة', req: 1 }, { k: 'phone', l: 'الهاتف' },
      { k: 'address', l: 'العنوان', full: 1 },
      { k: 'currency', l: 'رمز العملة الأساسية', ph: 'ل.س' }, { k: 'currencyName', l: 'اسم العملة الأساسية (للتفقيط)', ph: 'ليرة سورية' },
      { k: 'currency2', l: 'رمز العملة الثانية', ph: '$' }, { k: 'currency2Name', l: 'اسم العملة الثانية', ph: 'دولار أمريكي' },
      { k: 'rate', l: 'سعر الصرف الحالي (كم ليرة للدولار)', t: 'number', full: 1 },
      { k: 'showOld', l: 'إظهار المبالغ بالعملة القديمة أيضاً (قبل حذف الصفرين)', t: 'select', opts: [['1', 'نعم'], ['0', 'لا']] },
      { k: 'oldFactor', l: 'كل ليرة جديدة = كم ليرة قديمة', t: 'number' },
      { k: 'startDate', l: 'تاريخ بداية الفترة المحاسبية', t: 'date', req: 1 },
      { k: 'paperWidth', l: 'عرض ورق الطابعة الحرارية', t: 'select', opts: [['80', '80 مم (3 إنش)'], ['58', '58 مم (2 إنش)']] },
      { k: 'waMode', l: '🟢 إرسال الفاتورة والسند على واتساب', t: 'select', opts: [['text', '✉️ نص (يُرسل مباشرة إلى رقم الزبون)'], ['img', '🖼 صورة (تُفتح محادثة الزبون مباشرة — الصق الصورة وأرسلها)'], ['pdf', '📄 PDF (ملف بجودة كاملة يفتحه الزبون)']] },
      { k: 'waAutoDirect', l: '📲 الزبون الذي له رقم في بطاقته', t: 'select', opts: [['1', '⚡ أرسل عبر واتساب مباشرة إلى رقمه (دون سؤال)'], ['0', 'اسألني أول مرة لكل زبون']] },
      { k: 'waAuto', l: '📤 واتساب فواتير وقبوضات المندوب', t: 'select', opts: [['0', 'فقط عندما يختار المندوب «من جهاز المدير»'], ['1', 'كلها تذهب إلى صندوق الإرسال لديّ تلقائياً']] },
      { k: 'printFast', l: 'سرعة طباعة البلوتوث', t: 'select', opts: [['1', '⚡ سريعة (ضعف السرعة)'], ['0', 'عادية (أنعم قليلاً)']] },
      { k: 'receiptCp', l: 'عمود سعر المستهلك بالإيصال', t: 'select', opts: [['1', 'يظهر دائماً'], ['0', 'لا يظهر']] },
      { k: 'receiptHeader', l: 'سطر تحت اسم المحل بالإيصال (نشاطك، السجل التجاري…)', ph: 'شيبس، مياه، غازية، بسكويت — س.ت 384', t: 'textarea', full: 1 },
      { k: 'receiptStamp', l: 'ختم الشركة بآخر الإيصال', t: 'select', opts: [['1', 'يظهر'], ['0', 'لا يظهر']] },
      { k: 'receiptFooter', l: 'عبارة أسفل الإيصال', ph: 'صفة البيع من تاجر نصف جملة إلى تاجر مفرق', t: 'textarea', full: 1 },
    ], s)}
    <div class="fld full" style="margin-top:8px"><span>شعار الإيصال (صورة)</span>
      <div class="acts" style="align-items:center">${s.logo ? `<img src="${s.logo}" style="height:60px;border:1px solid var(--line);border-radius:8px;background:#fff">` : ''}
      <label class="btn">🖼 اختيار صورة<input type="file" id="logoF" accept="image/*" hidden></label>${s.logo ? '<button type="button" class="btn red" data-act="noLogo">إزالة</button>' : ''}</div></div>
    <div class="form-actions"><button class="btn pri">حفظ الإعدادات</button></div>
  </form>
  <div class="card" id="cloudCard"></div>
  ${window.Cloud && Cloud.info().admin ? '<div class="card"><h3>👑 صاحب البرنامج</h3><p class="muted">اشتراكات كل المحلات: الفعّال منها والمنتهي، وتمديد شهر أو سنة.</p><div class="acts"><a class="btn pri" href="#/admin">👑 الاشتراكات</a></div></div>' : ''}
  <div class="card"><h3>🧑‍💼 نقطة البيع (موبايلات المندوبين)</h3>
    <p class="muted">📷 <b>الباركود</b>: يصوّره المندوب بجهازه ← يصلك طلب ← تضغط «تفعيل» ← تُفتح لديه نقطة البيع فقط. دون إيميل أو كلمة سر.</p>
    <div id="posDevs"></div>
    <div class="acts"><button class="btn pri" data-act="posqr">📷 باركود نقطة البيع لموبايل المندوب</button></div>
  </div>
  <div class="card"><h3>النسخ الاحتياطي</h3>
    <p class="muted">${window.Cloud && Cloud.info().owner ? 'البيانات محفوظة على هذا الجهاز وعلى السحابة، وتُنشأ نسخة على السحابة تلقائياً كل يوم. ويمكنك أيضاً تنزيل نسخة ملف وحفظها في مكان آمن.' : 'البيانات محفوظة على هذا الجهاز فقط داخل المتصفح. خذ نسخة احتياطية بانتظام واحفظها في مكان آمن، ويمكنك نقلها لجهاز آخر.'}</p>
    <div class="acts"><button class="btn pri" data-act="export">⬇️ تنزيل نسخة احتياطية</button>
    <label class="btn">⬆️ استعادة نسخة<input type="file" id="imp" accept=".json,.txt,application/json,text/plain" hidden></label></div>
    <div id="cloudBk"></div>
    <div id="autoBk"></div>
  </div>
  <div class="card"><h3>أخرى</h3>
    <div class="acts"><button class="btn red" data-act="reset">🗑 مسح كل البيانات</button></div>
    <div id="storeUse" class="store-use"></div>
    <p class="muted" style="margin-top:10px">الإصدار: <b>${APP_VERSION}</b> — عدد الفواتير: ${db.invoices.length} — المواد: ${db.items.length} — السندات: ${db.vouchers.length} — القيود اليدوية: ${db.entries.length}</p>
  </div>`;
  if (window.Cloud) Cloud.card($('#cloudCard', view)); else $('#cloudCard', view).remove();
  posDevsCard($('#posDevs', view));
  storeUseCard($('#storeUse', view));
  autoBackup().then(() => autoBackupCard($('#autoBk', view)));
  cloudBackupCard($('#cloudBk', view));
  $('#sf', view).onsubmit = e => {
    e.preventDefault();
    Object.assign(db.settings, Object.fromEntries(new FormData(e.target)));
    save(); toast('تم حفظ الإعدادات');
  };
  $('#logoF', view).onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const im = new Image(), u = URL.createObjectURL(f);
    im.onload = () => {
      const h = 160, w = Math.round(im.width * h / im.height), c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
      db.settings.logo = c.toDataURL('image/png'); URL.revokeObjectURL(u); save(); toast('تم حفظ الشعار'); route();
    };
    im.src = u;
  };
  $('#imp', view).onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        if (!Array.isArray(d.accounts) || !Array.isArray(d.invoices)) throw 0;
        if (!confirm('سيتم استبدال كل البيانات الحالية بالنسخة المختارة. متابعة؟')) return;
        snapshotPre();
        const sd = seed(); db = { ...sd, ...d, settings: { ...sd.settings, ...d.settings } }; save(); if (window.Cloud && Cloud.trustLocal) Cloud.trustLocal(); toast('تمت الاستعادة'); go('#/');
      } catch (err) { toast('الملف غير صالح', 1); }
    };
    r.readAsText(f);
  };
  onAct(view, {
    noLogo: () => { db.settings.logo = ''; save(); route(); },
    posqr: () => posQR(),
    export: () => {
      const blob = new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' });
      Files.download(blob, `daftar-backup-${today()}.json`);
    },
    reset: async () => {
      const cloud = !!(window.Cloud && Cloud.info().company);
      if (!confirm('مسح كل البيانات نهائياً؟' + (cloud ? '\n\n⚠️ أنت متصل بالسحابة: ستُحذف بيانات الشركة من السحابة ومن كل الأجهزة (وجهاز المندوب)!' : ''))) return;
      if (prompt('اكتب كلمة: مسح') !== 'مسح') return;
      await snapshotPre();
      db = seed(); save(); if (window.Cloud && Cloud.trustLocal) Cloud.trustLocal(); toast('تم الحذف — توجد نسخة «قبل آخر استرجاع» في الإعدادات إذا أردت العودة'); go('#/');
    },
  });
};

/* ---- تبويب واحد شغّال ----
   إذا انفتح دفتر بتبويب أو شباك تاني (مثلاً التطبيق والمتصفح سوا)، القديم بيوقف وبيطلع عليه «استعمل هون».
   هيك ما بيكتبوا فوق بعض وبيضيع شغل واحد منهن */
(function tabGuard() {
  if (!('BroadcastChannel' in window)) return;
  const ch = new BroadcastChannel('daftar-tabs'), me = uid(), born = Date.now();
  let cover = null;
  const sleep = () => {
    window.__tabInactive = true;
    if (cover) return;
    try { const d = document.getElementById('dlg'); if (d && d.open) d.close(); } catch (e) { /* */ }
    cover = document.createElement('div'); cover.id = 'tabCover';
    cover.innerHTML = '<div class="tc-box"><div style="font-size:44px">📑</div><b>البرنامج مفتوح في تبويب أو نافذة أخرى</b><p>أُوقف هنا كي لا تختلط البيانات بين النافذتين.</p><button type="button" class="btn pri" id="tcUse">استخدمه هنا</button></div>';
    document.body.appendChild(cover);
    cover.querySelector('#tcUse').onclick = () => {
      ch.postMessage({ t: 'take', id: me, born: Date.now() });
      // منستنى التبويب التاني يخلّص حفظه، وبعدين منفتح من جديد بآخر البيانات
      let done = false; const go = () => { if (done) return; done = true; location.reload(); };
      ch.onmessage = e => { if (e.data && e.data.t === 'released') go(); };
      setTimeout(go, 1500);
    };
  };
  ch.onmessage = async e => {
    const m = e.data || {};
    if (m.id === me) return;
    if ((m.t === 'hello' || m.t === 'take') && !window.__tabInactive) {
      sleep();
      try { if (window.Store) await Store.flush(); } catch (er) { /* */ }
      ch.postMessage({ t: 'released', id: me, to: m.id, wrote: lastSaveAt >= (m.born || 0) - 3000 });
    } else if (m.t === 'released' && m.to === me && m.wrote && Date.now() - born < 5000) {
      // التبويب القديم كان عم يحفظ لحظة ما فتحنا: منفتح من جديد لناخد آخر شي حفظه
      try { if (!sessionStorage.getItem('daftar_tab_rl')) { sessionStorage.setItem('daftar_tab_rl', '1'); location.reload(); } } catch (er) { /* */ }
    }
  };
  try { setTimeout(() => sessionStorage.removeItem('daftar_tab_rl'), 8000); } catch (e) { /* */ }
  ch.postMessage({ t: 'hello', id: me, born });
})();

// مساحة التخزين على هالموبايل: بيانات البرنامج، والمستعمل من المسموح
async function storeUseCard(el) {
  if (!el) return;
  const data = new Blob([JSON.stringify(db)]).size;
  const u = window.Store ? await Store.usage() : null, idb = window.Store && Store.info().idb;
  if (!el.isConnected) return;
  const quota = u && u.quota ? u.quota : (idb ? 0 : 5e6), used = u && u.used ? Math.max(u.used, data) : data;
  const pct = quota ? Math.min(100, used / quota * 100) : 0;
  el.innerHTML = `<p><b>💾 مساحة التخزين على هذا الجهاز</b></p>
    <div class="su-bar"><i style="width:${Math.max(pct, 0.5).toFixed(2)}%"></i></div>
    <p class="muted" style="margin:6px 0 0">بيانات البرنامج: <b>${mbTxt(data)}</b> (${db.invoices.length} فاتورة، ${db.vouchers.length} سند، ${db.items.length} مادة)<br>
    المستخدم: <b>${mbTxt(used)}</b>${quota ? ` من <b>${mbTxt(quota)}</b> مسموح بها (${pct < 0.01 ? 'أقل من 0.01' : fmt(r2(pct))}٪)` : ''}<br>
    ${idb ? '✅ التخزين: IndexedDB (مساحة كبيرة)' : '⚠️ التخزين: القديم (localStorage — حوالي 5 ميغا فقط)'}</p>`;
}

/* ------------------------- لوحة صاحب البرنامج: اشتراكات كل المحلات ------------------------- */
V.admin = async (id, q, view) => {
  if (!window.Cloud || !Cloud.info().admin) return go('#/settings');
  view.innerHTML = '<div class="ph"><h2>👑 الاشتراكات</h2></div><p class="muted">⏳ جارٍ التحميل…</p>';
  let list;
  try { list = await Cloud.adminList() || []; } catch (e) { view.innerHTML = `<div class="card"><p class="bad">تعذّر التحميل: ${esc(e.message)}</p></div>`; return; }
  if (location.hash !== '#/admin') return;
  const day = t => (t ? isoLocal(new Date(t)) : '—');
  const status = c => {
    if (!c.paid_until) return '<b class="pos">♾ دون حد</b>';
    const left = Math.ceil((Date.parse(c.paid_until) - Date.now()) / 864e5);
    return left > 0 ? `<b class="${left <= 7 ? 'bad' : 'pos'}">✅ حتى ${day(c.paid_until)}</b> <small class="muted">(بقي ${left} يوم)</small>` : `<b class="neg">⛔ انتهى ${day(c.paid_until)}</b>`;
  };
  const n = { all: list.length, on: list.filter(c => !c.paid_until || Date.parse(c.paid_until) > Date.now()).length };
  view.innerHTML = `<div class="ph"><h2>👑 الاشتراكات</h2></div>
  <p class="muted">${n.all} محل — ${n.on} فعّال، ${n.all - n.on} منتهٍ. يحصل كل محل جديد على <b>شهر تجربة</b> تلقائياً، ثم يصبح للقراءة فقط (لا يُحذف شيء).</p>
  ${list.map(c => `<div class="card" data-id="${esc(c.id)}">
    <h3 style="margin:0">${esc(c.name || '—')}</h3>
    <p class="muted" style="margin:4px 0">${esc(c.email || '')} · أُنشئ ${day(c.created_at)} · ${fmt(c.recs || 0)} سجل · آخر نشاط ${day(c.last_at)}</p>
    <p style="margin:4px 0">${status(c)}</p>
    <div class="adm-row"><button class="btn pri" data-add="1">+ شهر</button><button class="btn pri" data-add="12">+ سنة</button><button class="btn" data-set="inf">♾ دون حد</button><button class="btn red" data-set="stop">⛔ إيقاف</button></div>
  </div>`).join('') || '<p class="muted">لا توجد محلات.</p>'}`;
  view.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const card = b.closest('[data-id]'), c = list.find(x => x.id === card.dataset.id); if (!c) return;
    let until;
    if (b.dataset.add) {
      // التمديد من آخر الاشتراك (أو من اليوم إذا خالص)
      const d = new Date(Math.max(Date.now(), c.paid_until ? Date.parse(c.paid_until) : Date.now()));
      d.setMonth(d.getMonth() + Number(b.dataset.add)); until = d.toISOString();
    } else if (b.dataset.set === 'inf') { if (!confirm(`جعل «${c.name}» دون حد (لا ينتهي أبداً)؟`)) return; until = null; }
    else { if (!confirm(`إيقاف «${c.name}» الآن؟ يصبح للقراءة فقط (لا يُحذف شيء)`)) return; until = new Date().toISOString(); }
    b.disabled = true;
    try { await Cloud.adminSet(c.id, until); toast('✓ ' + c.name + ': ' + (until ? 'حتى ' + day(until) : 'دون حد')); route(); }
    catch (err) { b.disabled = false; toast('تعذّر ذلك: ' + err.message, 1); }
  };
};
