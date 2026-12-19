#!/usr/bin/env bash
# تجهيز البرنامج للنشر على Cloudflare Pages: بس الملفات يلي بيحتاجها البرنامج بتنحط بمجلد dist
# (الفحوصات وملف قاعدة البيانات والشرح ما بينرفعوا عالموقع)
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
cp index.html styles.css manifest.json sw.js config.js icon.svg icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png favicon.ico favicon.png \
   app.js files.js store.js cloud.js printer.js import.js order.js voice.js calc.js dist/
cp -r app lib fonts print montaj dist/
echo "✓ dist جاهز: $(find dist -type f | wc -l) ملف"
