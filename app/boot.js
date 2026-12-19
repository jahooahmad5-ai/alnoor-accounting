'use strict';
// دفتر — الإقلاع: آخر ملف من ملفات الشاشات (لازم يضل آخر واحد) — بيجهّز الواجهة وبيفتح أول صفحة،
// وبيتابع تحديث البرنامج (service worker) وتثبيته كتطبيق. cloud.js وباقي الأدوات بيتحمّلوا بعده
// (الملفات بتنحمّل بالترتيب بـ index.html وكلها بتشوف متغيرات بعض — الترتيب مشروح بالـ README)

// (أدوات التثبيت لازم تكون قبل route(): الرئيسية بتستعملها من أول فتحة)
/* ---- تثبيت البرنامج كتطبيق (موبايل نقطة البيع ما عنده قائمة، فمنبيّن الزر بالرئيسية) ---- */
const isStandalone = () => { try { return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true; } catch (e) { return false; } };
function installCardHtml() {
  if (isStandalone()) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const how = ios ? 'من Safari: اضغط زر المشاركة <b>⬆️</b> ← <b>«إضافة إلى الشاشة الرئيسية»</b>'
    : 'من Chrome: اضغط <b>⋮</b> (في الأعلى) ← <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b>';
  return `<div class="card" id="installCard" style="text-align:center"><p><b>📲 ثبّت نقطة البيع كتطبيق</b></p>
    <p class="muted">تظهر أيقونة على الشاشة الرئيسية وتُفتح مباشرة دون المتصفح — وتعمل دون إنترنت.</p>
    ${window.__installEvt ? '<div class="acts" style="justify-content:center"><button type="button" class="btn pri" id="installNow">📲 التثبيت الآن</button></div>' : `<p class="muted" style="margin:0">${how}</p>`}</div>`;
}
function bindInstall(view) {
  const b = $('#installNow', view); if (!b) return;
  b.onclick = async () => {
    const e = window.__installEvt; if (!e) return;
    e.prompt(); const r = await e.userChoice.catch(() => null); window.__installEvt = null;
    if (r && r.outcome === 'accepted') { const c = $('#installCard'); if (c) c.remove(); toast('✓ أُضيفت نقطة البيع إلى الشاشة الرئيسية'); } else route();
  };
}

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

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  // عند وصول نسخة جديدة: إعادة تحميل الصفحة مرة واحدة لتظهر التحديثات
  let reloaded = false; const hadCtrl = !!navigator.serviceWorker.controller;
  // ما منعمل إعادة تحميل وإنت عم تكتب فاتورة أو قيد — منستنى لتطلع منها
  const busyNow = () => /^#\/(invoice|entry)\//.test(location.hash) || $('#dlg').open;
  const doReload = () => { if (reloaded) return; if (busyNow()) return window.addEventListener('hashchange', doReload, { once: true }); reloaded = true; location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadCtrl) return; doReload(); });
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
