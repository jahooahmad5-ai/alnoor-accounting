'use strict';
// المزامنة — التشغيل: آخر ملف من cloud/ (بعد ما تجهز كل أجزاء Cloud)
Cloud._in.start();
delete Cloud._in;
window.Cloud = Cloud;
if (/^#\/settings/.test(location.hash)) route();
