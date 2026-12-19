'use strict';
// الأشياء الصغيرة: تبويب واحد شغّال، ترقيم القيود، والسرعة (مع التأكد إنه الحسابات بتضل صح)
const assert = require('assert');
const { page, OWNER } = require('./helpers');

module.exports = [
  {
    name: 'تبويبين: القديم بيوقف وما بيكتب فوق الجديد، و«استعمل هون» بترجّعه',
    fn: async base => {
      const A = await page(base, { cloud: OWNER });
      await A.evaluate(async () => { db.items.push({ id: 'x1', name: 'من التبويب الأول' }); save(); await Store.flush(); });
      // تبويب تاني بنفس المتصفح
      const B = await A.context().newPage();
      B.errors = []; B.on('pageerror', e => B.errors.push(e.message)); B.on('dialog', d => d.accept());
      await B.route(/supabase\.co/, A.cloud.handler);
      await B.goto(base + '#/');
      await B.waitForFunction(() => window.Cloud && typeof route === 'function', null, { timeout: 15000 });
      await B.waitForTimeout(600);
      assert.strictEqual(await A.locator('#tabCover').isVisible(), true, 'التبويب القديم لازم يوقف');
      assert.strictEqual(await B.evaluate(() => db.items.some(i => i.id === 'x1')), true, 'التبويب الجديد لازم يشوف شغل القديم');
      // التبويب الجديد بيحفظ، وبعدين القديم بيحاول يحفظ (لازم ما يكتب فوقه)
      await B.evaluate(async () => { db.items.push({ id: 'x2', name: 'من التبويب التاني' }); save(); await Store.flush(); });
      await A.evaluate(async () => { db.items.push({ id: 'ghost', name: 'لازم ما ينحفظ' }); save(); await Store.flush(); });
      // «استعمل هون» بالقديم ← بيرجع شغّال بآخر البيانات، والتاني بيوقف
      await A.click('#tcUse'); await A.waitForTimeout(2200);
      await A.waitForFunction(() => window.Cloud && typeof route === 'function', null, { timeout: 15000 });
      const ids = await A.evaluate(() => db.items.map(i => i.id).sort().join(','));
      assert.strictEqual(ids, 'x1,x2', 'لازم ياخد آخر شي من التبويب التاني (وبلا شي من وقت ما كان موقف)');
      assert.strictEqual(await A.locator('#tabCover').count(), 0);
      assert.strictEqual(await B.locator('#tabCover').isVisible(), true);
      assert.deepStrictEqual([...A.errors, ...B.errors], []);
    },
  },
  {
    name: 'قيد الرصيد الافتتاحي بياخد رقمه من السيرفر، والقيد المكرر بلا نت بيتصلّح',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, hash: '#/parties' });
      p.cloud.counter = 500; // السيرفر واصل لرقم 500
      await p.click('[data-act=add]'); await p.waitForTimeout(300);
      await p.fill('#dlg [name=name]', 'زبون جديد'); await p.fill('#dlg [name=openBal]', '5000');
      await p.click('#dlg button.pri'); await p.waitForTimeout(300);
      const e = await p.evaluate(() => db.entries.slice(-1)[0]);
      assert.strictEqual(e.no, 501, 'الرقم لازم يكون من السيرفر (محجوز)'); assert.ok(!e.nl);
      const r = await p.evaluate(async () => {
        db.entries.push({ id: 'e1', no: 77, date: today(), desc: 'أ', lines: [] }, { id: 'e2', no: 77, nl: 1, date: today(), desc: 'ب', lines: [] }); save();
        await Cloud.sync(true); return db.entries.filter(x => ['e1', 'e2'].includes(x.id)).map(x => x.no);
      });
      assert.strictEqual(r[0], 77); assert.notStrictEqual(r[1], 77);
    },
  },
  {
    name: 'السرعة: الأرصدة وآخر سعر للزبون بيطلعوا متل الحساب اليدوي تماماً، ومع آلاف الفواتير بتضل سريعة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      const r = await p.evaluate(() => {
        for (let i = 0; i < 120; i++) db.items.push({ id: 'i' + i, code: String(i + 1), name: 'مادة ' + i, sellPrice: 1000, buyPrice: 900, openQty: 500, openCost: 900 });
        for (let i = 0; i < 300; i++) db.accounts.push({ id: 'c' + i, code: '112' + String(i + 1).padStart(4, '0'), name: 'زبون ' + i, type: 'asset', parent: 'customers', group: false });
        for (let i = 0; i < 20000; i++) db.invoices.push({ id: 'v' + i, type: i % 13 ? 'sale' : 'saleReturn', no: i + 1, date: '2026-' + String(1 + (i % 11)).padStart(2, '0') + '-' + String(1 + (i % 27)).padStart(2, '0'), pay: i % 3 ? 'credit' : 'cash', cashAcc: 'cash', party: 'c' + (i % 300), cur: i % 17 ? 'base' : 'fx', rate: i % 17 ? '' : 13000, lines: [{ item: 'i' + (i % 120), qty: 1 + (i % 4), price: i % 17 ? 900 + (i % 50) : 0.1 }], discount: i % 5, created: i });
        for (let i = 0; i < 3000; i++) db.vouchers.push({ id: 'r' + i, type: 'receipt', no: i + 1, date: '2026-0' + (1 + (i % 9)) + '-15', acc: 'c' + (i % 300), cashAcc: 'cash', amount: 100 + i, cur: 'base', rate: '', created: i });
        const t0 = performance.now(); save(); engine(); const home = (location.hash = '#/', route(), performance.now() - t0);
        // حساب يدوي بطيء للمقارنة
        let worst = 0;
        for (let k = 0; k < 300; k += 37) {
          const id = 'c' + k; let dr = 0, cr = 0;
          for (const e of engine().entries) for (const l of e.lines) if (l.acc === id) { dr += l.dr; cr += l.cr; }
          worst = Math.max(worst, Math.abs((dr - cr) - partyBal(acc(id))));
        }
        const R = rollAll(), cust = natural(acc('customers'), R.customers);
        let sum = 0; for (let k = 0; k < 300; k++) sum += partyBal(acc('c' + k));
        // حساب جديد بينضاف وبينشاف دغري (فهرس الحسابات بيتجدّد)
        db.accounts.push({ id: 'fresh', code: '1129999', name: 'جديد', type: 'asset', parent: 'customers', group: false });
        const fresh = !!acc('fresh') && children('customers').some(a => a.id === 'fresh');
        return { home: Math.round(home), worst, groupDiff: Math.abs(cust - sum), fresh };
      });
      assert.ok(r.worst < 0.01, 'رصيد زبون مختلف عن الحساب اليدوي: ' + r.worst);
      assert.ok(r.groupDiff < 0.01, 'مجموع العملاء مختلف: ' + r.groupDiff);
      assert.strictEqual(r.fresh, true);
      assert.ok(r.home < 4000, 'الشاشة الرئيسية بطيئة كتير مع 20 ألف فاتورة: ' + r.home + 'ms');
      // آخر سعر للزبون (بالطريقة السريعة) = الطريقة القديمة
      // فاتورة جديدة بلا زبون: نافذة «اختار العميل» بتطلع لحالها — منستناها (على جهاز بطيء بتتأخر) ومنسكّرها
      await p.go('#/invoice/new?type=sale'); await p.closePicker(); await p.click('[data-act=more]');
      await p.selectOption('[name=party]', 'c7'); await p.dispatchEvent('[name=party]', 'change'); await p.click('[data-act=moreDone]');
      await p.click('#scanIn'); await p.keyboard.type('مادة 7'); await p.waitForTimeout(300);
      const shown = (await p.locator('.sg-meta').first().innerText()).match(/[\d,]+/)[0].replace(/,/g, '');
      const expect = await p.evaluate(() => {
        let best = null;
        for (const d of db.invoices) { if (d.type !== 'sale' || d.party !== 'c7') continue; const l = d.lines.find(x => x.item === 'i7'); if (!l || !num(l.price)) continue; const k = d.date + String(d.created).padStart(15, '0'); if (!best || k > best.k) best = { k, p: num(l.price) * docRate(d) }; }
        // آخر سعر للزبون بينفع بس إذا ضمن ±15٪ عن سعر البطاقة
        const it = db.items.find(x => x.id === 'i7');
        return best && r2(best.p) >= minSell(it) && r2(best.p) <= maxSell(it) ? String(r2(best.p)) : String(num(it.sellPrice));
      });
      assert.strictEqual(shown, expect);
    },
  },
  {
    name: 'حجم الخط: A+ و A− من القائمة بيكبّروا ويصغّروا البرنامج، وبيضل محفوظ عالموبايل بعد ما يرجع يفتح',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      const h = () => p.evaluate(() => document.querySelector('#view').getBoundingClientRect().width > 0 && document.querySelector('.top b').getBoundingClientRect().height);
      const h0 = await h();
      await p.evaluate(() => document.querySelector('#fontCtl [data-f="1"]').click());
      await p.evaluate(() => document.querySelector('#fontCtl [data-f="1"]').click());
      assert.match(await p.evaluate(() => document.getElementById('fontPct').textContent), /120%/);
      assert.ok(await h() > h0 * 1.15, 'الخط ما كبر');
      assert.strictEqual(await p.evaluate(() => localStorage.getItem('daftar_font')), '120');
      await p.asReload(); await p.waitForTimeout(300);
      assert.match(await p.evaluate(() => document.getElementById('fontPct').textContent), /120%/);
      assert.ok(await h() > h0 * 1.15, 'ما ضل محفوظ');
      for (let i = 0; i < 10; i++) await p.evaluate(() => document.querySelector('#fontCtl [data-f="-1"]').click());
      assert.match(await p.evaluate(() => document.getElementById('fontPct').textContent), /80%/, 'أصغر شي 80%');
      assert.ok(await h() < h0, 'الخط ما صغر');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'زر الرجوع: من أي صفحة بيرجع للرئيسية، ومن الرئيسية بيطلع من البرنامج',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      const h = () => p.evaluate(() => location.hash);
      const nav = async r => { await p.evaluate(r => { document.body.classList.add('menu-open'); document.querySelector(`#nav a[data-r=${r}]`).click(); }, r); await p.waitForTimeout(300); };
      // الرئيسية ← الفواتير ← الديون ← المواد (من القائمة وبـ go)
      await nav('invoices'); await nav('debts');
      await p.evaluate(() => go('#/items')); await p.waitForTimeout(300);
      assert.strictEqual(await h(), '#/items');
      await p.goBack(); await p.waitForTimeout(300);
      assert.match(await h(), /^(#\/?)?$/, 'الرجوع لازم يوصل للرئيسية دغري');
      assert.match(await p.text('#view'), /./);
      // من الرئيسية: الرجوع بيطلع من البرنامج
      await p.goBack(); await p.waitForTimeout(300);
      assert.ok(!p.url().startsWith(base), 'لازم يطلع من البرنامج: ' + p.url());
      const errs = p.errors.filter(m => !/sessionStorage/.test(m)); // سكربت الفحص نفسه على about:blank بعد ما طلعنا
      // البرنامج انفتح على صفحة داخلية: الرجوع بيوصل للرئيسية
      const q = await page(base, { cloud: OWNER, hash: '#/debts' });
      await q.goBack(); await q.waitForTimeout(300);
      assert.match(await q.evaluate(() => location.hash), /^(#\/?)?$/);
      assert.ok(q.url().startsWith(base));
      // ورجوع من الرئيسية لصفحة عن طريق go('#/') ما بيكدّس
      await q.evaluate(() => go('#/invoices')); await q.waitForTimeout(250);
      await q.evaluate(() => go('#/')); await q.waitForTimeout(250);
      assert.match(await q.evaluate(() => location.hash), /^(#\/?)?$/);
      await q.goBack(); await q.waitForTimeout(300);
      assert.ok(!q.url().startsWith(base), 'من الرئيسية الرجوع بيطلع: ' + q.url());
      assert.deepStrictEqual(errs, [], JSON.stringify(errs));
    },
  },
  {
    name: 'الآلة الحاسبة: زرها الصغير بنص حجمه القديم (28px بدل 54px) بأيقونة التطبيق، ومساحة الكبس أكبر منه شوي، وبينسحب، ونافذتها بتفتح جنبه ضمن الشاشة وبتحسب',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.go('#/invoice/new?type=purchase');
      const f = await p.evaluate(() => {
        const r = document.getElementById('calcFab').getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, d = r.width / 2;
        const on = (dx, dy) => { const e = document.elementFromPoint(cx + dx, cy + dy); return !!e && !!e.closest('#calcFab'); };
        return { w: r.width, h: r.height, near: [on(0, 0), on(d + 6, 0), on(-d - 6, 0), on(0, d + 6), on(0, -d - 6)], far: on(d + 16, 0) };
      });
      assert.ok(f.w >= 24 && f.w <= 32 && f.h === f.w, 'الزر بنص حجمه القديم (54px): ' + f.w);
      assert.ok(await p.evaluate(() => !!document.querySelector('#calcFab svg use[href="#i-calc"]') && !document.getElementById('calcFab').textContent.trim()), 'أيقونة الحاسبة من أيقونات التطبيق (مش إيموجي الأباكوس)');
      assert.deepStrictEqual(f.near, [true, true, true, true, true], 'مساحة الكبس أوسع من الزر شوي');
      assert.strictEqual(f.far, false, 'بس مو كتير: ما بتسرق الكبس من شي جنبه');
      // الكبس بيفتح النافذة: جوّا الشاشة وما بتغطّي الزر
      await p.click('#calcFab');
      const g = await p.evaluate(() => { const b = document.getElementById('calcBox').getBoundingClientRect(), z = document.getElementById('calcFab').getBoundingClientRect(); return { b, z, vw: innerWidth, vh: innerHeight, hidden: document.getElementById('calcBox').hidden }; });
      assert.strictEqual(g.hidden, false);
      assert.ok(g.b.left >= 0 && g.b.top >= 0 && g.b.right <= g.vw && g.b.bottom <= g.vh, 'النافذة جوّا الشاشة');
      assert.ok(g.b.bottom <= g.z.top + 1 || g.b.top >= g.z.bottom - 1, 'النافذة ما بتغطّي الزر');
      for (const k of ['2', '5', '×', '4']) await p.click(`#calcBox [data-k="${k}"]`);
      assert.strictEqual(await p.evaluate(() => document.getElementById('calcOut').textContent), '100');
      await p.click('#calcBox [data-k="close"]');
      // السحب: بيتحرّك الزر ومكانه بينحفظ
      const z0 = await p.evaluate(() => { const r = document.getElementById('calcFab').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top }; });
      await p.mouse.move(z0.x, z0.y); await p.mouse.down(); await p.mouse.move(z0.x + 90, z0.y - 70, { steps: 6 }); await p.mouse.up();
      const z1 = await p.evaluate(() => { const r = document.getElementById('calcFab').getBoundingClientRect(); return { l: r.left, t: r.top, saved: localStorage.getItem('daftar_calc_pos') }; });
      assert.ok(Math.abs(z1.l - (z0.l + 90)) < 3 && Math.abs(z1.t - (z0.t - 70)) < 3, 'الزر تحرّك مع الإصبع: ' + JSON.stringify([z0, z1]));
      assert.ok(z1.saved && JSON.parse(z1.saved).x > 0, 'مكانه بينحفظ');
      assert.strictEqual(await p.evaluate(() => document.getElementById('calcBox').hidden), true, 'السحب ما بيفتح النافذة');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'رقم الإصدار يلي بيطلع بالبرنامج = رقم النسخة بـ index.html (لما يتحدث البرنامج بيبيّن الرقم الجديد)',
    fn: async () => {
      const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
      const ver = fs.readFileSync(path.join(root, 'core/app.js'), 'utf8').match(/const APP_VERSION = '([\d.]+)'/)[1];
      const vs = [...new Set([...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/\?v=([\d.]+)/g)].map(m => m[1]))];
      assert.deepStrictEqual(vs, [ver], `APP_VERSION (${ver}) لازم يساوي ?v= بـ index.html (${vs})`);
    },
  },
  {
    name: 'ملفات البرنامج (core/ app/ cloud/ tools/): كلها بتنحمّل بـ index.html، وكلها بالكاش (sw.js) بنفس الترتيب، وكلها بتنرفع (build.sh)',
    fn: async () => {
      const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
      const DIRS = ['core', 'app', 'cloud', 'tools'];
      const onDisk = DIRS.flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.js')).map(f => d + '/' + f));
      const read = f => fs.readFileSync(path.join(root, f), 'utf8'), html = read('index.html'), sw = read('sw.js'), build = read('build.sh');
      const inHtml = [...html.matchAll(/["']((?:core|app|cloud|tools)\/[\w-]+\.js)\?v=/g)].map(m => m[1]);
      const inSw = [...sw.match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(f => DIRS.some(d => f.startsWith(d + '/')));
      assert.deepStrictEqual([...inHtml].sort(), [...onDisk].sort(), 'كل ملف .js بهالمجلدات لازم ينحط بـ index.html (والعكس)');
      assert.deepStrictEqual(inSw, inHtml, 'sw.js لازم يكون فيه نفس الملفات وبنفس الترتيب (حتى يشتغل البرنامج بلا نت)');
      const stray = fs.readdirSync(root).filter(f => f.endsWith('.js') && !['config.js', 'sw.js'].includes(f));
      assert.deepStrictEqual(stray, [], 'ملفات البرنامج مكانها بالمجلدات (core/ app/ cloud/ tools/) — بالجذر بس config.js و sw.js');
      DIRS.forEach(d => assert.match(build, new RegExp(`cp -r [^\\n]*\\b${d}\\b`), `build.sh لازم ينسخ ${d}/ للنشر`));
      // الترتيب: التخزين قبل الكل، النواة أول وحدة، الموجّه (V) قبل الشاشات، الإقلاع آخر الشاشات، وقلب المزامنة أول cloud/ والتشغيل آخرها
      assert.ok(html.indexOf('core/store.js') < html.indexOf('Store.start('), 'core/store.js لازم ينحمّل قبل Store.start');
      const list = inHtml.filter(f => f !== 'core/store.js'), at = f => list.indexOf(f);
      assert.strictEqual(list[0], 'core/app.js', 'النواة لازم تكون أول ملف');
      const apps = list.filter(f => f.startsWith('app/')), clouds = list.filter(f => f.startsWith('cloud/'));
      assert.deepStrictEqual(apps.slice(0, 3), ['app/ui.js', 'app/access.js', 'app/router.js'], 'أدوات الواجهة والصلاحيات والموجّه (V) قبل كل الشاشات');
      assert.strictEqual(apps[apps.length - 1], 'app/boot.js', 'ملف الإقلاع لازم يكون آخر ملف بـ app/');
      assert.strictEqual(clouds[0], 'cloud/sync.js', 'قلب المزامنة أول ملف بـ cloud/');
      assert.strictEqual(clouds[clouds.length - 1], 'cloud/start.js', 'تشغيل المزامنة آخر ملف بـ cloud/');
      assert.ok(at('app/boot.js') < at('cloud/sync.js'), 'الشاشات قبل المزامنة');
    },
  },
];
