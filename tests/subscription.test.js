'use strict';
// الاشتراك: تجربة شهر، وبعدها البرنامج للقراءة بس (ولا شي بينحفظ ولا بيرتفع) — ولوحة صاحب البرنامج
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const inDays = n => new Date(Date.now() + n * 864e5).toISOString();
const CO = paid_until => [{ id: 'c1', name: 'شركة الاختبار', owner: 'u-owner', paid_until }];

module.exports = [
  {
    name: 'آخر أسبوع بالتجربة: شريط «باقي كم يوم» والحفظ شغّال عادي',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { companies: CO(inDays(2.5)) } });
      await p.evaluate(() => Cloud.sync(true)); await p.go('#/');
      assert.match(await p.$eval('#subBar', e => e.innerText), /بقي 3 أيام/);
      await p.evaluate(() => { db.items.push({ id: 'okIt', name: 'سكر' }); save(); });
      for (let i = 0; i < 20 && !p.cloud.pushed.some(x => x.id === 'okIt'); i++) { await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(150); }
      assert.ok(p.cloud.pushed.some(x => x.id === 'okIt'), 'لازم يرتفع');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'الشهر خلص: للقراءة بس — الشاشات بتفتح، بس أي حفظ بيوقف وما بيرتفع شي (والبيانات القديمة بتضل)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { companies: CO(inDays(-1)) } });
      await p.evaluate(() => { db.items.push({ id: 'old1', name: 'رز' }); save(); });
      await p.evaluate(() => Cloud.sync(true)); await p.go('#/items');
      assert.match(await p.$eval('#subBar', e => e.innerText), /انتهى الاشتراك/);
      assert.match(await p.text(), /رز/, 'البيانات القديمة بتنقرا');
      assert.ok(!p.cloud.pushed.some(x => x.id === 'old1'), 'يلي ما ارتفع قبل ما بيرتفع (السيرفر رح يرفض) — بيضل لحتى يتجدد');
      // محاولة إضافة مادة
      await p.evaluate(() => { db.items.push({ id: 'new1', name: 'جديد' }); save(); });
      await p.waitForSelector('#subStop');
      assert.match(await p.$eval('#subStop', e => e.innerText), /لم يُحفظ/);
      await Promise.all([p.waitForNavigation(), p.click('#subOk')]);
      await p.waitForTimeout(500);
      assert.strictEqual(await p.evaluate(() => db.items.some(i => i.id === 'new1')), false, 'التعديل ما انحفظ');
      assert.strictEqual(await p.evaluate(() => db.items.some(i => i.id === 'old1')), true);
      // انجدد: الحفظ رجع، ويلي كان معلّق بيرتفع
      p.cloud.companies[0].paid_until = inDays(365);
      await p.evaluate(() => Cloud.sync(true));
      assert.ok(p.cloud.pushed.some(x => x.id === 'old1'), 'بعد التجديد بيرتفع');
      assert.strictEqual(await p.$('#subBar'), null);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'بلا تاريخ (محل صاحب البرنامج) ما في شريط ولا قفل، ولوحة «الاشتراكات» لصاحب البرنامج بس',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { companies: CO(null) } });
      await p.evaluate(() => Cloud.sync(true)); await p.go('#/settings');
      assert.strictEqual(await p.$('#subBar'), null);
      assert.doesNotMatch(await p.text(), /الاشتراكات/);
      await p.go('#/admin');
      assert.strictEqual(await p.evaluate(() => location.hash), '#/settings');
    },
  },
  {
    name: 'لوحة الاشتراكات: بتبيّن المحلات، و«+ سنة» بتمدّد من آخر الاشتراك، و«وقّف» بيخلّيه خالص',
    fn: async base => {
      const until = inDays(10);
      const cos = [...CO(null), { id: 'c2', name: 'محل التجربة', owner: 'u2', paid_until: until }, { id: 'c3', name: 'محل خالص', owner: 'u3', paid_until: inDays(-5) }];
      const p = await page(base, { cloud: OWNER, cloudOpts: { companies: cos, admin: true } });
      await p.evaluate(() => Cloud.sync(true)); await p.go('#/settings');
      await p.click('a[href="#/admin"]'); await p.waitForSelector('[data-id=c2]');
      const t = await p.text();
      assert.match(t, /3 محل — 2 فعّال، 1 منتهٍ/);
      assert.match(t, /محل التجربة[\s\S]*بقي 10 يوم/);
      assert.match(t, /محل خالص[\s\S]*انتهى/);
      await p.click('[data-id=c2] [data-add="12"]'); await p.waitForTimeout(400);
      const s = p.cloud.adminSets.pop();
      assert.strictEqual(s.p_company, 'c2');
      const want = new Date(until); want.setMonth(want.getMonth() + 12);
      assert.ok(Math.abs(Date.parse(s.p_until) - want) < 864e5, 'سنة من آخر الاشتراك');
      await p.waitForSelector('[data-id=c3]'); await p.click('[data-id=c3] [data-set=stop]'); await p.waitForTimeout(400);
      assert.ok(Date.parse(p.cloud.adminSets.pop().p_until) <= Date.now());
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'محل جديد من شاشة القفل: حساب جديد ← اسم المحل ← «ابدأ التجربة» ← بيفتح البرنامج كامل (السيرفر بيعطيه شهر)',
    fn: async base => {
      const p = await page(base, { cloud: null, hash: '#/', cloudOpts: { companies: [] } });
      // الموبايل كان عليه محل تاني (طلع منه بس بياناته لسا عالموبايل)
      await p.evaluate(() => { db.items.push({ id: 'oldShop', name: 'مادة محل تاني' }); db.accounts.push({ id: 'oldCust', code: '112099', name: 'زبون محل تاني', type: 'asset', parent: 'customers', group: false }); save(); });
      assert.match(await p.text(), /البرنامج مقفل/);
      await p.fill('[name=email]', 'new@shop.test'); await p.fill('[name=password]', '123456');
      await p.click('#cUp'); await p.waitForSelector('#cNewBox:not([hidden])');
      await p.click('#cNew'); await p.waitForTimeout(200);
      assert.match(await p.text(), /البرنامج مقفل/, 'بلا اسم ما بيكمّل');
      await p.fill('[name=cname]', 'محل الأمل');
      await p.click('#cNew'); await p.waitForTimeout(1200);
      assert.doesNotMatch(await p.text(), /البرنامج مقفل/);
      assert.strictEqual(await p.evaluate(() => [Cloud.info().owner, db.settings.company]).then(x => x.join('|')), 'true|محل الأمل');
      assert.ok(p.cloud.pushed.some(x => x.kind === 'settings'), 'إعدادات المحل ارتفعت');
      assert.ok(!p.cloud.pushed.some(x => x.id === 'oldShop' || x.id === 'oldCust'), 'ولا شي من المحل التاني بيرتفع');
      assert.strictEqual(await p.evaluate(() => db.items.length + db.accounts.filter(a => a.id === 'oldCust').length), 0, 'المحل الجديد فاضي');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'شاشة القفل: صاحب محل عنده شركة ما بيطلعله «محل جديد» — بس شركته',
    fn: async base => {
      const p = await page(base, { cloud: null, hash: '#/' });
      await p.fill('[name=email]', 'boss@test'); await p.fill('[name=password]', '123456');
      await p.click('#cIn'); await p.waitForTimeout(800);
      assert.strictEqual(await p.locator('#cNewBox:not([hidden])').count(), 0);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
