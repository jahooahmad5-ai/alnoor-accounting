'use strict';
// «قديش انباع»: القطع والمبلغ والربح حسب المجموعة والمادة، المرتجع، الفترة، المندوب، والفواتير لمادة وحدة
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const setup = p => p.evaluate(() => {
  db.groups.push({ id: 'food', code: '1', name: 'غذائيات', parent: null }, { id: 'rice', code: '11', name: 'رز وبرغل', parent: 'food' }, { id: 'clean', code: '2', name: 'منظفات', parent: null });
  db.items.push({ id: 'ri', name: 'رز', unit: 'كيس', group: 'rice', sellPrice: 500, buyPrice: 400, buyOk: 1, openQty: 100, openCost: 400 });
  db.items.push({ id: 'su', name: 'سكر', group: 'food', sellPrice: 1000, buyPrice: 900, buyOk: 1, openQty: 100, openCost: 900 });
  db.items.push({ id: 'so', name: 'صابون', group: 'clean', sellPrice: 200, buyPrice: 150, buyOk: 1, openQty: 100, openCost: 150 });
  db.items.push({ id: 'xx', name: 'متفرقات', sellPrice: 100, buyPrice: 50, buyOk: 1, openQty: 100, openCost: 50 });
  ensureWalkin();
  const inv = (id, type, lines, o = {}) => db.invoices.push({ id, type, no: id, date: today(), pay: 'cash', cashAcc: 'cash', party: 'walkin', cur: 'base', rate: '', lines, discount: 0, created: 1, ...o });
  inv('a', 'sale', [{ item: 'ri', qty: 10, price: 500 }, { item: 'su', qty: 2, price: 1000 }, { item: 'so', qty: 4, price: 200 }]);
  inv('b', 'sale', [{ item: 'ri', qty: 5, price: 500 }, { item: 'xx', qty: 1, price: 100 }], { rep: 'محمد صعوبي' });
  inv('c', 'saleReturn', [{ item: 'ri', qty: 3, price: 500 }]);
  inv('d', 'sale', [{ item: 'ri', qty: 20, price: 500 }], { date: daysAgo(3), rep: 'محمد صعوبي' });
  save();
});

module.exports = [
  {
    name: 'قديش انباع: حسب المجموعة الرئيسية والمادة، ناقص المرتجع، وبس هاليوم افتراضياً',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/');
      assert.match(await p.text(), /المبيعات حسب المادة/);
      await p.go('#/report/soldby');
      const t = await p.text('#rep');
      assert.match(t, /عدد القطع 19/); // 10+2+4+5+1−3
      assert.match(t, /غذائيات \(2 مادة\) 14 8,000 1,400/); // رز 12 (6000، ربح 1200) + سكر 2 (2000، ربح 200)
      assert.match(t, /منظفات \(1 مادة\) 4 800 200/);
      assert.match(t, /— بدون مجموعة — \(1 مادة\) 1 100 50/);
      assert.match(t, /رز كيس 12 مرتجع 3 6,000 1,200/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'قديش انباع: الكبس على مجموعة بيفتح فروعها، وعلى مادة بيطلع فواتيرها؛ فلتر المندوب والفترة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/report/soldby');
      await p.click('[data-act=sbg][data-id=food]'); await p.waitForTimeout(350);
      let t = await p.text('#rep');
      assert.match(t, /رز وبرغل \(1 مادة\) 12/);
      assert.match(t, /غذائيات \(1 مادة\) 2/, 'السكر مباشرة تحت غذائيات');
      assert.doesNotMatch(t, /صابون/);
      await p.click('[data-act=sbi][data-id=ri]'); await p.waitForTimeout(350);
      t = await p.text('#rep');
      assert.match(t, /الفواتير/);
      assert.match(t, /مرتجع c .* -3/);
      // محمد صعوبي، آخر 30 يوم، كل المواد
      const from = await p.evaluate(() => daysAgo(29));
      await p.go('#/report/soldby?from=' + from + '&rep=' + encodeURIComponent('محمد صعوبي'));
      t = await p.text('#rep');
      assert.match(t, /عدد القطع 26/); // 20 + 5 + 1
      assert.match(t, /رز كيس 25 12,500 2,500/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
