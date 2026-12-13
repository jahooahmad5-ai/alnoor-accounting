'use strict';
// دفتر — الإعدادات، التبويب الواحد، والإقلاع (لازم يضل آخر ملف)
// (جزء من app.js — الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض)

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
      { k: 'realizedFx', l: 'تجريبي — فروقات الصرف عند تسديد فاتورة مرتبطة', t: 'select', opts: [['0', 'متوقف (لا تغيير على الحسابات)'], ['1', 'تفعيل للسندات الجديدة فقط']] },
      { k: 'freezeNewCosts', l: 'تجريبي — تثبيت كلفة فواتير المبيع الجديدة للمدير', t: 'select', opts: [['0', 'متوقف (لا تغيير على الحسابات)'], ['1', 'تفعيل للفواتير الجديدة فقط بعد التحقق من توافق الأجهزة']] },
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
  <div class="card"><h3>أرشيف الفترة المحاسبية</h3>
    <p class="muted">تنزيل صورة ثابتة للقيود والأرصدة وكميات المخزون حتى تاريخ محدد. لا يقفل الفترة ولا يستبدل البيانات، والتكاليف التقديرية مبيّنة فيه. احفظ الملف بمكان آمن.</p>
    <div class="acts"><input type="date" id="periodThrough" value="${today()}" max="${today()}" aria-label="نهاية الفترة"><button type="button" class="btn" data-act="periodExport">⬇️ تنزيل أرشيف الفترة</button>
    <label class="btn">مقارنة بأرشيف محفوظ<input type="file" id="periodCompare" accept=".json,application/json" hidden></label></div>
    <p class="muted">المقارنة للقراءة فقط، ولا تستعيد البيانات أو تقفل الفترة. اختر أرشيفاً موثوقاً لنفس المنشأة؛ تطابق الاسم والعملة لا يثبت هوية المنشأة.</p>
    <p id="periodCompareResult" role="status"></p>
    <div class="acts"><button type="button" class="btn" data-act="periodReadiness">فحص جاهزية إقفال الفترة</button></div>
    <div id="periodReadinessResult" role="status"></div>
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
  $('#periodCompare', view).onchange = async e => {
    const f=e.target.files[0], result=$('#periodCompareResult',view);
    e.target.value='';
    if(!f) return;
    if(window.Cloud && Cloud.info().linked && (Cloud.info().busy || Cloud.info().pending)) {
      result.textContent='أكمل المزامنة أولاً قبل مقارنة الأرشيف'; return;
    }
    try {
      const raw=JSON.parse(await f.text());
      if(window.Cloud && Cloud.info().linked && (Cloud.info().busy || Cloud.info().pending))
        throw new Error('أكمل المزامنة أولاً قبل مقارنة الأرشيف');
      const r=comparePeriodArchive(raw);
      result.textContent=(r.match?'الحقول المقارنة متطابقة':'اختلافات تحتاج مراجعة: '+r.differences.join('، '))+
        ' | حتى '+r.through+' | عدد الحقول المقارنة: '+r.comparedFields+
        ' | مشكلات التدقيق الحالية: '+r.currentIssueCount+' | تكاليف تقديرية: '+r.currentEstimateCount+
        ' | هذه ليست شهادة إقفال أو تحققاً من هوية الملف.';
    } catch(err) { result.textContent='تعذرت المقارنة: '+(err.message||'ملف غير صالح'); }
  };
  $('#imp', view).onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const raw = JSON.parse(r.result);
        const d = backupFileLedger(raw);
        if (!validBackup(d)) throw 0;
        if (!confirm('سيتم استبدال كل البيانات الحالية بالنسخة المختارة. متابعة؟')) return;
        const source = raw?.format === 'alnoor-company-backup-v1' ? raw.company : null;
        if (await restoreLedger(d, source)) { toast('تمت الاستعادة'); go('#/'); }
      } catch (err) { toast(err?.message === 'النسخة تخص شركة أخرى — لم يتم استبدال البيانات' ? err.message : 'الملف غير صالح', 1); }
    };
    r.readAsText(f);
  };
  onAct(view, {
    noLogo: () => { db.settings.logo = ''; save(); route(); },
    posqr: () => posQR(),
    periodReadiness: () => {
      const el=$('#periodReadinessResult',view);
      try {
        const r=periodCloseReadiness($('#periodThrough',view).value,window.Cloud?Cloud.info():null,navigator.onLine);
        el.replaceChildren();
        const head=document.createElement('p');head.textContent=r.localChecksPassed?'نجحت الفحوصات المحلية الأولية، الإقفال غير مفعّل.':'الفترة تحتاج معالجة قبل الإقفال.';el.append(head);
        for(const issue of [...r.blockers,...r.issues]){
          const p=document.createElement('p');p.textContent=issue;el.append(p);
        }
        if(r.estimated.length){
          const p=document.createElement('p');p.textContent='المستندات المتأثرة بالتكلفة التقديرية: '+r.affected.join('، ');el.append(p);
        }
        const note=document.createElement('p');note.textContent=r.notice;el.append(note);
      }catch(e){el.textContent=e.message||'تعذّر فحص الفترة';}
    },
    periodExport: () => {
      if(window.Cloud && Cloud.info().linked && (Cloud.info().busy || Cloud.info().pending))
        return toast('أكمل المزامنة أولاً قبل إعداد أرشيف الفترة',1);
      try {
        const archive=periodLedgerSnapshot($('#periodThrough',view).value);
        if(archive.issues.length || archive.estimated.length) {
          if(!confirm('الأرشيف يحتوي '+archive.issues.length+' مشكلة تدقيق و'+archive.estimated.length+' حركة بتكلفة تقديرية. هذه نسخة للمراجعة وليست إقفالاً نهائياً. تنزيل؟')) return;
        }
        const blob=new Blob([JSON.stringify(archive,null,2)],{type:'application/json'});
        const a=document.createElement('a'),url=URL.createObjectURL(blob);
        a.href=url;a.download='alnoor-period-review-'+archive.through+'.json';
        document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      } catch(e) { toast(e.message,1); }
    },
    export: () => {
      const blob = new Blob([JSON.stringify(backupFilePayload(db), null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `daftar-backup-${today()}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    reset: async () => {
      const cloud = !!(window.Cloud && Cloud.info().company);
      if (!confirm('مسح كل البيانات نهائياً؟' + (cloud ? '\n\n⚠️ المسح لشركة مرتبطة بالسحابة موقوف مؤقتاً لحماية عمليات الأجهزة الأخرى.' : ''))) return;
      if (prompt('اكتب كلمة: مسح') !== 'مسح') return;
      if (await replaceLedgerSafely(seed())) { toast('تم الحذف — توجد نسخة «قبل آخر استرجاع» في الإعدادات إذا أردت العودة'); go('#/'); }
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

/* ------------------------- الإقلاع ------------------------- */
$('#appName').textContent = APP_NAME;
$('#topTitle').textContent = APP_NAME;
$('#coName').textContent = db.settings.company;
/* حجم خط البرنامج: لكل موبايل لحاله (ما بيتزامن)، من 80% لـ 160% */
const FONT_KEY = 'daftar_font';
const fontGet = () => { let v = 100; try { v = +localStorage.getItem(FONT_KEY) || 100; } catch (e) { /* */ } return Math.min(160, Math.max(80, v)); };
function fontApply(v) {
  v = Math.min(160, Math.max(80, Math.round(v / 10) * 10));
  try { if (v === 100) localStorage.removeItem(FONT_KEY); else localStorage.setItem(FONT_KEY, v); } catch (e) { /* */ }
  document.documentElement.style.setProperty('--fz', v / 100);
  document.body.classList.toggle('fz', v !== 100);
  const p = $('#fontPct'); if (p) p.textContent = v + '%';
  return v;
}
fontApply(fontGet());
$('#fontCtl').onclick = e => { const b = e.target.closest('[data-f]'); if (b) toast('🔠 حجم الخط ' + fontApply(fontGet() + 10 * b.dataset.f) + '%'); };
$('#menuBtn').onclick = () => document.body.classList.toggle('menu-open');
$('#backdrop').onclick = () => document.body.classList.remove('menu-open');
window.addEventListener('hashchange', route);
applySellerUI();
histInit();
route();
// بعد التحديث: رسالة إنه البرنامج تحدّث ولأي إصدار
try {
  const pv = localStorage.getItem('daftar_ver');
  if (pv && pv !== APP_VERSION) setTimeout(() => toast(`✅ تحدّث البرنامج للإصدار ${APP_VERSION}`), 800);
  localStorage.setItem('daftar_ver', APP_VERSION);
} catch (e) { /* */ }

// A worker update must not interrupt an active accounting operation.
function safeUpdateReload({blocked,flush,reload}) {
  let running=false,reloaded=false;
  return async function attempt() {
    if(running||reloaded)return false;
    running=true;
    try {
      if(blocked())return false;
      if((await flush())===false||blocked())return false;
      reloaded=true;reload();return true;
    } catch(e) {return false;}
    finally {running=false;}
  };
}
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  const hadCtrl=!!navigator.serviceWorker.controller;
  const blocked=()=>{
    if(window.__tabInactive||window.__savingDocument||!window.Cloud||!window.Store||
       /^#\/(invoice|entry|voucher)\//.test(location.hash)||document.querySelector('dialog[open]'))return true;
    const c=Cloud.info();
    return !!(c.busy||c.pending||c.reviewPending||c.recoveryPending||c.verifiedRestorePending);
  };
  const apply=safeUpdateReload({blocked,flush:()=>Store.flush(),reload:()=>location.reload()});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!hadCtrl||document.getElementById('safeUpdateBtn'))return;
    const b=document.createElement('button');b.id='safeUpdateBtn';b.type='button';b.className='btn pri';
    b.textContent='⬆️ تحديث متاح — احفظ عملك ثم اضغط هنا';
    b.style.cssText='display:block;margin:8px auto';
    b.onclick=async()=>{b.disabled=true;if(!(await apply())){b.disabled=false;toast('أكمل الحفظ والمزامنة وأغلق المستندات المفتوحة قبل التحديث',1);}};
    document.body.prepend(b);
  });
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredPrompt = e; window.__installEvt = e; $('#installBtn').hidden = false;
  // رئيسية نقطة البيع مفتوحة: منبدّل الشرح بزر «تثبيت هلق»
  const c = $('#installCard'); if (c) { c.outerHTML = installCardHtml(); bindInstall($('#view')); }
});
window.addEventListener('appinstalled', () => { window.__installEvt = null; deferredPrompt = null; $('#installBtn').hidden = true; const c = $('#installCard'); if (c) c.remove(); });
$('#installBtn').onclick = async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; window.__installEvt = null; $('#installBtn').hidden = true; };
