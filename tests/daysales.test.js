'use strict';
// «مبيعات المواد باليوم» و«أرباح المواد» انشالوا (مكررين) — روابطهن القديمة بتروح على «قديش انباع»
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const setup = p => p.evaluate(() => {
  db.items.push({ id: 'su', name: 'سكر', unit: 'كغ', sellPrice: 1000, buyPrice: 900, openQty: 500, openCost: 900 });
  db.items.push({ id: 'ri', name: 'رز', sellPrice: 2000, buyPrice: 1500, openQty: 500, openCost: 1500 });
  ensureWalkin();
  const inv = (id, type, lines, o = {}) => db.invoices.push({ id, type, no: id, date: today(), pay: 'cash', cashAcc: 'cash', party: 'walkin', cur: 'base', rate: '', lines, discount: 0, created: 1, ...o });
  inv('a', 'sale', [{ item: 'su', qty: 10, price: 1000 }, { item: 'ri', qty: 2, price: 2000 }]);
  inv('b', 'sale', [{ item: 'su', qty: 5, price: 1000 }], { rep: 'محمد' });
  inv('c', 'saleReturn', [{ item: 'su', qty: 3, price: 1000 }]);
  inv('d', 'sale', [{ item: 'ri', qty: 7, price: 2000 }], { date: daysAgo(1) });
  inv('e', 'purchase', [{ item: 'su', qty: 100, price: 900 }]);
  save();
});

module.exports = [
  {
    name: 'الروابط القديمة (مبيعات المواد باليوم / أرباح المواد) بتفتح «قديش انباع» بنفس اليوم والمندوب',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      const y = await p.evaluate(() => daysAgo(1));
      await p.go('#/report/daysales?day=' + y + '&rep=' + encodeURIComponent('محمد'));
      assert.strictEqual(decodeURIComponent(await p.evaluate(() => location.hash)), '#/report/soldby?from=' + y + '&to=' + y + '&rep=محمد');
      await p.go('#/report/itemprofit?from=' + y);
      assert.strictEqual(await p.evaluate(() => location.hash), '#/report/soldby?from=' + y);
      await p.go('#/report/daysales');
      assert.match(await p.text(), /عدد القطع 14/); // اليوم: سكر 10+5−3 ورز 2
      // الرئيسية: ما عاد في «مبيعات اليوم بالمواد» ولا «قيد يومية» ولا «سند قبض» (موجودين بمطرح تاني)
      await p.go('#/');
      const t = await p.text();
      assert.doesNotMatch(t, /مبيعات اليوم بالمواد|قيد يومية/);
      assert.strictEqual(await p.$$eval('.quick a[href="#/vouchers?new=receipt"]', a => a.length), 0);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
