'use strict';
// تعديل سعر المبيع ببطاقة المادة = سعر جديد لكل الزباين (حتى اللي كانوا ماخدين أرخص)،
// والسعر الخاص اللي بينعطى لزبون بعد التعديل بينحفظ إله
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const newInv = async (p, names) => {
  await p.evaluate(() => { leaveGuard = null; }); await p.go('#/invoices'); await p.go('#/invoice/new?type=sale');
  await p.click('#dlg >> text=أبو أحمد'); await p.waitForTimeout(300);
  for (const n of names) { await p.fill('#scanIn', n); await p.keyboard.press('Enter'); await p.waitForTimeout(300); }
  return p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ln-card')].map(c => [c.querySelector('.ln-name').textContent.trim(), +c.querySelector('[data-f=price]').value])));
};
const editSell = async (p, id, v) => {
  await p.evaluate(() => { leaveGuard = null; }); await p.go('#/items'); await p.click(`[data-act=edit][data-id=${id}]`);
  await p.fill('#dlg [name=sellPrice]', String(v)); await p.click('#dlg button.pri'); await p.waitForTimeout(300);
};

module.exports = [
  {
    name: 'تعديل سعر البطاقة بينزل عند كل الزباين (لفوق ولتحت)، والسعر الخاص بعد التعديل بينحفظ للزبون',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(() => {
        db.items.push({ id: 'su', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 900, openQty: 100, openCost: 900 });
        db.items.push({ id: 'ri', code: '2', name: 'رز', sellPrice: 1000, buyPrice: 900, openQty: 100, openCost: 900 });
        db.accounts.push({ id: 'c1', code: '112001', name: 'أبو أحمد', type: 'asset', parent: 'customers', group: false });
        db.invoices.push({ id: 's1', type: 'sale', no: '1', date: daysAgo(3), pay: 'credit', cashAcc: '', party: 'c1', cur: 'base', rate: '', lines: [{ item: 'su', qty: 1, price: 950 }, { item: 'ri', qty: 1, price: 950 }], discount: 0, created: Date.now() - 1e6 });
        save();
      });
      // قبل التعديل: الزبون بياخد سعره (950)
      assert.deepStrictEqual(await newInv(p, ['سكر', 'رز']), { 'سكر': 950, 'رز': 950 });
      // رفع سعر السكر لـ 1100: السكر بالسعر الجديد، والرز بيضل على سعر الزبون
      await editSell(p, 'su', 1100);
      assert.deepStrictEqual(await newInv(p, ['سكر', 'رز']), { 'سكر': 1100, 'رز': 950 });
      // سعر خاص للزبون بعد التعديل (1050) ← بينحفظ إله
      await p.fill('.ln-card:has-text("سكر") [data-f=price]', '1050'); await p.waitForTimeout(200);
      await p.click('[data-act=save]'); await p.waitForTimeout(500);
      assert.deepStrictEqual(await newInv(p, ['سكر']), { 'سكر': 1050 });
      // تنزيل سعر البطاقة لـ 980 ← الكل بياخد 980
      await editSell(p, 'su', 980);
      assert.deepStrictEqual(await newInv(p, ['سكر']), { 'سكر': 980 });
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
