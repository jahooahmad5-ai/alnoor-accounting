'use strict';
/* =====================================================================
   تخزين البيانات بـ IndexedDB (مساحة أكبر بكتير من localStorage)
   - أول مرة: بينقل البيانات من localStorage لحاله، وبعد ما تنحفظ هون بيمسح القديمة
   - البرنامج بيشتغل بالذاكرة، والحفظ بيصير بالخلفية بالترتيب (آخر نسخة بتغلب)
   - إذا IndexedDB مش متوفر: منرجع لـ localStorage متل قبل
   ===================================================================== */
const Store = (() => {
  const KEY = 'daftar-db-v1', DBN = 'daftar', OS = 'kv';
  let idb = null, ok = false, boot = null, pending = null, chain = Promise.resolve(), lastErr = '';

  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(OS);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
  const get = k => new Promise((res, rej) => {
    const q = idb.transaction(OS).objectStore(OS).get(k);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
  const put = (k, v) => new Promise((res, rej) => {
    const tx = idb.transaction(OS, 'readwrite');
    tx.objectStore(OS).put(v, k);
    tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort'));
  });
  const del = k => new Promise((res, rej) => {
    const tx = idb.transaction(OS, 'readwrite'); tx.objectStore(OS).delete(k);
    tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
  });
  const keys = () => new Promise((res, rej) => {
    const q = idb.transaction(OS).objectStore(OS).getAllKeys();
    q.onsuccess = () => res(q.result.map(String)); q.onerror = () => rej(q.error);
  });
  const timeout = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms))]);

  // Fail closed on unreadable or corrupt existing data. Never overwrite it with a seed.
  function validate(raw) {
    if (raw == null) return;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.accounts)) throw new Error('invalid accounting database');
    for (const k of ['items','groups','invoices','vouchers','entries','transfers']) {
      if (d[k] !== undefined && !Array.isArray(d[k])) throw new Error('invalid ' + k);
    }
  }
  // A local rescue copy, never a cloud restore. Do not copy session secrets.
  async function checkpointBeforeUpdate(raw, release, io) {
    if (raw == null || !release) return null;
    const from = io.version();
    if (from === release) return null;
    const stateText = io.cloud();
    const state = stateText == null ? {} : JSON.parse(stateText);
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw Error('invalid cloud state');
    const k = 'bak:update-' + io.unique();
    const snapshot = JSON.stringify({at:io.now(), company:state.company || state.dataCompany || null,
      userId:state.session?.uid || null, fromVersion:from || 'unknown', toVersion:release,
      db:JSON.parse(raw)});
    await io.put(k, snapshot);
    if (await io.get(k) !== snapshot) throw Error('update checkpoint verification failed');
    return k;
  }
  async function init(release) {
    let ls = null, lsError = null; try { ls = localStorage.getItem(KEY); } catch (e) { lsError = e; }
    validate(ls);
    try {
      if (!window.indexedDB) throw new Error('no idb');
      idb = await timeout(open(), 4000);
      let s = await get(KEY);
      if (lsError) throw lsError;
      validate(s);
      // Confirm the checkpoint before any ledger migration or application code.
      await checkpointBeforeUpdate(ls || s, release, {
        version:()=>localStorage.getItem('daftar_ver'),
        cloud:()=>localStorage.getItem('daftar-cloud-v1'),
        unique:()=>Date.now()+'-'+crypto.randomUUID(),
        now:()=>Date.now(), put, get
      });
      // بيانات بـ localStorage = يا أول نقل، يا نسخة أحدث كتبها إصدار قديم: هي يلي منعتمدها
      if (ls) {
        // Preserve the IndexedDB copy if a legacy/emergency copy differs.
        if (s != null && s !== ls) await put('bak:storage-conflict-' + Date.now(), JSON.stringify({ at: Date.now(), db: JSON.parse(s) }));
        await put(KEY, ls); s = ls;
        try { localStorage.removeItem(KEY); } catch (e) { /* */ }
      }
      boot = s == null ? null : s; ok = true;
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* */ }
    } catch (e) {
      ok = false; lastErr = String(e && e.message || e);
      // An unavailable IndexedDB may contain the only current copy.
      // Do not start a blank database or prefer an unverified fallback.
      if (window.indexedDB || lsError || (ls && release && localStorage.getItem('daftar_ver') !== release)) throw e;
      boot = ls;
    }
  }
  // البيانات وقت فتح البرنامج (نص JSON)
  function read() { const b = boot; boot = null; return b; }
  // حفظ: بالترتيب، وإذا في كذا حفظ ورا بعض منكتب آخر وحدة بس
  function write(str) {
    if (!ok) {
      try { localStorage.setItem(KEY, str); lastErr = ''; chain = Promise.resolve(true); }
      catch (e) { lastErr = String(e && e.message || e); chain = Promise.resolve(false); }
      return chain;
    }
    pending = str;
    chain = chain.then(async () => {
      if (pending == null) return !lastErr;
      const v = pending; pending = null;
      try {
        await put(KEY, v);
        // A stale emergency copy must not replace the newer IndexedDB data on restart.
        try { localStorage.removeItem(KEY); } catch (e) { /* storage disabled */ }
        lastErr = ''; return true;
      }
      catch (e) {
        lastErr = String(e && e.message || e);
        try { localStorage.setItem(KEY, v); lastErr = ''; return true; }
        catch (e2) {
          if (window.toast) toast('تعذّر الحفظ: مساحة التخزين ممتلئة', 1);
          return false;
        }
      }
    });
    return chain;
  }
  const flush = () => chain;
  async function usage() {
    try { const e = await navigator.storage.estimate(); return { used: e.usage || 0, quota: e.quota || 0 }; } catch (e) { return null; }
  }
  // تحميل باقي ملفات البرنامج بعد ما تجهز البيانات: بتنزل كلها سوا (أسرع)، بس بتشتغل بالترتيب (async = false)
  function start(files, done, release) {
    init(release).then(async () => {
      for (const f of files) {
        await new Promise((resolve,reject)=>{
          const sc=document.createElement('script');sc.src=typeof f==='string'?f:f.src;sc.async=false;
          if(typeof f==='object'&&f.integrity){sc.integrity=f.integrity;sc.crossOrigin='anonymous';}
          sc.onload=resolve;sc.onerror=()=>reject(Error('Release script unavailable'));
          document.body.appendChild(sc);
        });
      }
      if(done)done();
    }).catch(() => {
      const app = document.querySelector('.app');
      if (app) app.style.display = 'none';
      const box = document.createElement('div');
      box.style.cssText = 'max-width:520px;margin:40px auto;padding:24px;text-align:center';
      box.textContent = '⚠️ تعذّر قراءة بيانات المحاسبة أو تأكيد نسخة الإنقاذ قبل التحديث. أُوقف البرنامج لحماية بياناتك. لا تمسح بيانات المتصفح. أعد فتح التطبيق أو تواصل مع المدير.';
      const retry = document.createElement('button');
      retry.textContent = 'إعادة المحاولة'; retry.onclick = () => location.reload();
      box.appendChild(document.createElement('br')); box.appendChild(retry);
      document.body.appendChild(box);
    });
  }
  // مفاتيح إضافية (للنسخ الاحتياطية الأوتوماتيكية) — بس إذا IndexedDB شغّال
  const extra = {
    get: k => (ok ? get(k) : Promise.resolve(null)),
    put: (k, v) => (ok ? put(k, v) : Promise.reject(new Error('no idb'))),
    del: k => (ok ? del(k) : Promise.resolve()),
    keys: pre => (ok ? keys().then(l => l.filter(k => k.startsWith(pre))) : Promise.resolve([])),
  };
  return { start, read, write, flush, usage, ...extra, info: () => ({ idb: ok, err: lastErr }) };
})();
window.Store = Store;
