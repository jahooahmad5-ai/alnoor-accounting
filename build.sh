#!/usr/bin/env bash
# تجهيز البرنامج للنشر على Cloudflare (بيشغّله Workers Builds مع كل دمج على main): بس الملفات يلي بيحتاجها البرنامج بتنحط بمجلد dist
# (الفحوصات وملف قاعدة البيانات والشرح ما بينرفعوا عالموقع)
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
cp index.html styles.css manifest.json sw.js config.js icon.svg icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png favicon.ico favicon.png dist/
cp -r core app cloud tools lib fonts print montaj dist/
echo "✓ dist جاهز: $(find dist -type f | wc -l) ملف"
