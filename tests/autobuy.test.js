'use strict';
// تقرير «مواد سعر شرائها مو حقيقي»: بيلقط اللي انعبّى لحاله (المبيع − 20٪) واللي ما إلها سعر شراء، والتصليح منه بيصلّح الربح
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const fmtN = n => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
module.exports = [
  {
    name: 'بيطلع بالتقرير اللي سعره انعبّى لحاله، والتصليح بيعدّل البطاقة وفاتورة شراء المواد السالبة والربح',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(() => {
        db.items.push({ id: 'au', code: '1', name: 'سكر', sellPrice: 1000 }); // بينعبّى لحاله
        db.items.push({ id: 'h8', code: '2', name: 'رز', sellPrice: 500, buyPrice: 400 }); // 80٪ بالضبط (بيانات قديمة)
        db.items.push({ id: 'ok', code: '3', name: 'شاي', sellPrice: 100, buyPrice: 90 }); // حقيقي
        db.items.push({ id: 'no', code: '4', name: 'زيت', sellPrice: 0, buyPrice: 0 }); // ما إلها سعر
        fillPrices(db.items[db.items.length - 4]);
        db.invoices.push({ id: 's1', type: 'sale', no: '1', date: daysAgo(2), pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'au', qty: 10, price: 1000 }], discount: 0, created: 1 });
        save();
      });
      // شراء المواد السالبة بالسعر الأوتوماتيكي (800)
      await p.go('#/invoice/new?type=purchase&neg=1');
      await p.click('[data-act=save]'); await p.waitForTimeout(400);
      await p.go('#/report/income');
      assert.match(await p.text(), /3 مادة سعر شرائها غير حقيقي/);
      // عمود «بالقديم» بقائمة الدخل: بيطلع بس إذا العملة القديمة شغّالة، وهو المبلغ × معامل القديم
      await p.evaluate(() => { db.settings.showOld = '1'; db.settings.oldFactor = '100'; });
      await p.go('#/'); await p.go('#/report/income');
      const oc = await p.evaluate(() => { const t = document.querySelector('#rep table') || document.querySelector('table'); return { th: [...t.querySelectorAll('thead th')].map(x => x.textContent), net: [...t.querySelectorAll('tfoot td')].map(x => x.textContent) }; });
      assert.deepStrictEqual(oc.th, ['البند', 'المبلغ', 'بالقديم']);
      assert.strictEqual(oc.net[2], fmtN(Number(oc.net[1].replace(/,/g, '')) * 100));
      await p.evaluate(() => { db.settings.showOld = ''; });
      await p.go('#/'); await p.go('#/report/income');
      assert.doesNotMatch(await p.text('thead'), /بالقديم/);
      await p.go('#/report/autobuy');
      const t = await p.text();
      assert.match(t, /سكر/); assert.match(t, /رز/); assert.match(t, /زيت/); assert.doesNotMatch(t, /شاي/);
      assert.match(t, /3 مادة/);
      // سعر السكر الحقيقي 900
      await p.fill('[data-buy=au]', '900'); await p.click('[data-act=fixbuy][data-id=au]'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => {
        const it = db.items.find(i => i.id === 'au'), iv = db.invoices.find(i => i.early);
        return [it.buyPrice, it.autoBuy, iv.lines[0].price, r2(engine().moves.filter(m => m.item === 'au' && m.kind === 'sale').reduce((s, m) => s + m.cost, 0))];
      });
      assert.deepStrictEqual(r, [900, undefined, 900, 9000]);
      assert.doesNotMatch(await p.text(), /سكر/);
      // فرق أكتر من 20٪ ممنوع متل بطاقة المادة
      await p.fill('[data-buy=h8]', '100'); await p.click('[data-act=fixbuy][data-id=h8]'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => db.items.find(i => i.id === 'h8').buyPrice), 400);
      // سعره الحقيقي فعلاً 400 (= المبيع − 20٪ بالصدفة): 💾 بنفس السعر لازم يشيله من التنبيه وما يرجع
      await p.fill('[data-buy=h8]', '400'); await p.click('[data-act=fixbuy][data-id=h8]'); await p.waitForTimeout(400);
      assert.strictEqual(await p.evaluate(() => buyAuto(db.items.find(i => i.id === 'h8'))), '');
      assert.doesNotMatch(await p.text('#rep'), /رز/);
      // ببطاقة المادة: سعر شراء جديد = المبيع − 20٪ بالضبط ← حقيقي (كتبته إنت)
      const k = await p.evaluate(() => { const it = { id: 'nw', code: '9', name: 'برغل', sellPrice: 1000, buyPrice: 0 }; db.items.push(it); fillPrices(it); const a = buyAuto(it); return a; });
      assert.strictEqual(k, 'auto');
      await p.go('#/items'); await p.evaluate(() => itemForm(db.items.find(i => i.id === 'nw'))); await p.waitForTimeout(200);
      await p.fill('#dlg [name=buyPrice]', '800'); await p.fill('#dlg [name=buyPrice]', '850'); await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => buyAuto(db.items.find(i => i.id === 'nw'))), '');
      // مسحت سعر الشراء ← بينعبّى لحاله وبيرجع التنبيه
      await p.evaluate(() => itemForm(db.items.find(i => i.id === 'nw'))); await p.waitForTimeout(200);
      await p.fill('#dlg [name=buyPrice]', ''); await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => buyAuto(db.items.find(i => i.id === 'nw'))), 'auto');
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
