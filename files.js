/* =====================================================================
   ملفات: تنزيل ومشاركة (واتساب، Drive...) — مكان واحد بدل ما يتكرر بكل شاشة
   ===================================================================== */
const Files = (() => {
  // تنزيل ملف عالجهاز (مجلد التنزيلات)
  function download(file, name) {
    const u = URL.createObjectURL(file), a = document.createElement('a');
    a.href = u; a.download = name || file.name || 'file';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 3000);
  }
  // الجهاز بيقدر يشارك هالملفات؟ (الموبايل غالباً إي، الكمبيوتر غالباً لأ)
  const canShare = files => !!(navigator.share && navigator.canShare && navigator.canShare({ files }));
  // مشاركة من قائمة الجهاز. بترجع:
  //   'shared' انبعتت · 'cancel' المستخدم سكّر القائمة · 'denied' المتصفح رفض لأنها تأخرت كتير عن الكبسة
  //   'error' فشلت لسبب تاني · 'none' الجهاز ما بيدعم مشاركة الملفات
  // (المشاركة بتبلّش فوراً بنفس الكبسة — منادي هالدالة بلا انتظار شي قبلها)
  async function share(files, extra = {}) {
    if (!canShare(files)) return 'none';
    try { await navigator.share({ files, ...extra }); return 'shared'; }
    catch (e) { return e && e.name === 'AbortError' ? 'cancel' : e && e.name === 'NotAllowedError' ? 'denied' : 'error'; }
  }
  // مشاركة، وإذا الجهاز ما بيدعمها: تنزيل
  async function shareOrDownload(file, extra) {
    const r = await share([file], extra);
    if (r === 'none') download(file);
    return r === 'none' ? 'downloaded' : r;
  }
  return { download, canShare, share, shareOrDownload };
})();
window.Files = Files;
