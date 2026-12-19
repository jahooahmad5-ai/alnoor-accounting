'use strict';
// المزامنة — النسخة الاحتياطية اليومية على السحابة (جزء من Cloud، القلب بـ cloud/sync.js)
Object.assign(Cloud, (() => {
  const I = Cloud._in, { st, http, saveSt, linked } = I;

  /* ---------- نسخة احتياطية يومية على السحابة (لصاحب الشركة) ----------
     النسخ يلي على الموبايل بتروح إذا ضاع الموبايل أو انمسح المتصفح — هي بتضل بالسحابة وبترجعلها من أي جهاز.
     نسخة وحدة باليوم (أول مزامنة ناجحة)، مضغوطة، آخر BAK_DAYS يوم. ما منكتب فوق نسخة اليوم إذا انعملت. */
  const BAK_DAYS = 30;
  const dayStr = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  async function pack(str) {
    if (!window.CompressionStream) return 'js:' + str;
    const blob = await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const url = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
    return 'gz:' + String(url).slice(String(url).indexOf(',') + 1);
  }
  async function unpack(t) {
    t = String(t || '');
    if (t.startsWith('js:')) return t.slice(3);
    if (!t.startsWith('gz:')) throw new Error('نسخة غير معروفة');
    if (!window.DecompressionStream) throw new Error('هذا المتصفح قديم ولا يستطيع فتح النسخة — حدّثه');
    const bin = atob(t.slice(3)), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  let bakBusy = false;
  async function cloudBackup(force) {
    if (bakBusy || !linked() || !st.owner) return;
    if (!navigator.onLine) { if (force) throw new Error('لا يوجد اتصال بالإنترنت'); return; }
    const day = dayStr(new Date());
    if (!force && st.bakDay === day) return;
    // إذا الجدول ناقص أو صار خطأ: منرجع نجرّب بعد ساعة (مش مع كل مزامنة)
    if (!force && st.bakFail && Date.now() - st.bakFail < 36e5) return;
    // ما منحفظ نسخة فاضية (موبايل لسا ما نزلت عليه البيانات)
    if (!db.invoices.length && !db.items.length && !db.vouchers.length) return;
    bakBusy = true;
    try {
      const raw = JSON.stringify(db), data = await pack(raw);
      const info = { inv: db.invoices.length, vch: db.vouchers.length, items: db.items.length, raw: raw.length, ver: typeof APP_VERSION === 'string' ? APP_VERSION : '' };
      // «نسخة هلق» بتكتب فوق نسخة اليوم، الأوتوماتيكية لا
      await http('/rest/v1/backups', { method: 'POST', headers: { Prefer: `resolution=${force ? 'merge' : 'ignore'}-duplicates,return=minimal` }, body: JSON.stringify({ company_id: st.company, day, data, size: data.length, info }) });
      const old = dayStr(new Date(Date.now() - BAK_DAYS * 864e5));
      await http('/rest/v1/backups?company_id=eq.' + encodeURIComponent(st.company) + '&day=lt.' + old, { method: 'DELETE' }).catch(() => {});
      st.bakDay = day; st.bakAt = Date.now(); st.bakFail = 0; st.bakErr = ''; saveSt();
    } catch (e) {
      st.bakFail = Date.now(); st.bakErr = String(e && e.message || e); saveSt();
      if (force) { bakBusy = false; throw e; }
    }
    bakBusy = false;
  }
  async function backupList() {
    if (!linked() || !st.owner) return [];
    const l = await http('/rest/v1/backups?select=day,size,info,created_at&company_id=eq.' + encodeURIComponent(st.company) + '&order=day.desc');
    return Array.isArray(l) ? l : [];
  }
  async function backupGet(day) {
    const l = await http('/rest/v1/backups?select=data&company_id=eq.' + encodeURIComponent(st.company) + '&day=eq.' + encodeURIComponent(day));
    if (!Array.isArray(l) || !l.length) throw new Error('النسخة غير موجودة');
    return JSON.parse(await unpack(l[0].data));
  }
  I.plug({ cloudBackup });
  return { cloudBackup, backupList, backupGet };
})());
