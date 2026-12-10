'use strict';
// الأرباح اليومية: الربح بالضبط (بيطابق قائمة الدخل)، المواد يلي انباع منها أكتر من الموجود بسعر الشراء، المصاريف، والتنبيهات
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const setup = p => p.evaluate(() => {
  // رز: بالمستودع 3 بس بكلفة 400، وسعر الشراء الجديد 450 — انباع 8 (نسي فاتورة شراء الـ5 الباقيين)
  db.items.push({ id: 'ri', name: 'رز', sellPrice: 500, buyPrice: 450, buyOk: 1, openQty: 3, openCost: 400 });
  // شاي: موجود كفاية
  db.items.push({ id: 'te', name: 'شاي', sellPrice: 100, buyPrice: 80, buyOk: 1, openQty: 50, openCost: 80 });
  ensureWalkin();
  const inv = (id, type, lines, o = {}) => db.invoices.push({ id, type, no: id, date: today(), pay: 'cash', cashAcc: 'cash', party: 'walkin', cur: 'base', rate: '', lines, discount: 0, created: 1, ...o });
  inv('a', 'sale', [{ item: 'ri', qty: 8, price: 500 }]);
  inv('b', 'sale', [{ item: 'te', qty: 10, price: 100 }], { discount: 50 });
  inv('c', 'saleReturn', [{ item: 'te', qty: 2, price: 100 }]);
  inv('d', 'sale', [{ item: 'te', qty: 5, price: 100 }], { date: daysAgo(1) });
  db.vouchers.push({ id: 'v1', type: 'payment', no: 'v1', date: today(), acc: 'general', cashAcc: 'cash', amount: 100, cur: 'base', rate: '', note: 'غدا' });
  save();
});

module.exports = [
  {
    name: 'الأرباح اليومية: الكمية الناقصة بسعر الشراء، والمرتجع والحسم والمصاريف، وبيطابق قائمة الدخل',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      const r = await p.evaluate(() => {
        const P = dayProfit(today()), RU = rollup(sums(today(), today()));
        return { T: P.T, est: P.est.map(x => [x.it.name, x.qty, x.price, x.cost]), inc: r2(natural(acc('revenue'), RU.revenue) - natural(acc('expenses'), RU.expenses)) };
      });
      // رز: 3×400 + 5×450 = 3450 ← ربح 4000−3450 = 550
      // شاي: (1000−50) − 10×80 = 150، مرتجع: −(200 − 160) = −40
      assert.deepStrictEqual(r.est, [['رز', 5, 450, 2250]]);
      assert.strictEqual(r.T.sales, 4000 + 950 - 200);
      assert.strictEqual(r.T.cogs, 3450 + 800 - 160);
      assert.strictEqual(r.T.gross, 550 + 150 - 40);
      assert.strictEqual(r.T.net, 660 - 100);
      assert.strictEqual(r.T.net, r.inc, 'لازم يطابق قائمة الدخل لنفس اليوم');

      await p.go('#/report/dayprofit');
      const t = await p.text('#rep');
      assert.match(t, /رز: 5 × 450 = 2,250/);
      assert.match(t, /سجّل فاتورة الشراء المنسية/);
      assert.match(t, /صافي الربح 560/);
      assert.match(t, /مصاريف عامة -100/);
      assert.match(t, /آخر 7 أيام/);
      // اليوم السابق: بس فاتورة d ← 500 − 400 = 100 وكلها إلها شراء
      await p.click('[data-act=day][data-id="' + await p.evaluate(() => daysAgo(1)) + '"]'); await p.waitForTimeout(350);
      const y = await p.text('#rep');
      assert.match(y, /الربح دقيق/);
      assert.match(y, /صافي الربح 100/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'بعد ما تنزل فاتورة الشراء المنسية بتاريخها: الكلفة بسعرها الحقيقي والتنبيه بيروح',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.evaluate(() => { db.invoices.push({ id: 'pp', type: 'purchase', no: 'pp', date: today(), early: true, pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'ri', qty: 5, price: 420 }], discount: 0, created: 0 }); save(); });
      const T = await p.evaluate(() => dayProfit(today()).T);
      // 3×400 + 5×420 = 3300 ← ربح الرز 700
      assert.strictEqual(T.gross, 700 + 150 - 40);
      await p.go('#/report/dayprofit');
      assert.match(await p.text('#rep'), /الربح دقيق/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'مادة انباعت وسعر شرائها مو حقيقي: تنبيه أحمر ورابط لتصليح السعر',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(() => {
        db.items.push({ id: 'x', name: 'بسكوت', sellPrice: 1000 });
        db.invoices.push({ id: 's', type: 'sale', no: 's', date: today(), pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'x', qty: 2, price: 1000 }], discount: 0, created: 1 });
        fillPrices(db.items[db.items.length - 1]); save();
      });
      await p.go('#/');
      assert.match(await p.text(), /الأرباح اليومية/);
      await p.go('#/report/dayprofit');
      const t = await p.text('#rep');
      assert.match(t, /بسكوت: 2 × 800 = 1,600/);
      assert.match(t, /سعر شرائها غير حقيقي/);
      assert.match(t, /اكتب سعر الشراء الحقيقي لـ 1 مادة/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
