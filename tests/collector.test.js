'use strict';
// محصّل الديون: موبايل بيوصله زباين محدّدين بس، وبيقبض منهن دفعات على صندوقه
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const SALIM = { ...REP, posReq: { company: 'c1', name: 'سليم' } };
// يلي بيبعته السيرفر لموبايل سليم (السيرفر نفسه بيفلتر — هون منمثّل النتيجة)
const RECORDS = [
  { kind: 'accounts', id: 'customers', data: { id: 'customers', code: '112', name: 'الزبائن', type: 'asset', parent: 'receivables', group: true } },
  { kind: 'accounts', id: 'receivables', data: { id: 'receivables', code: '11', name: 'الذمم', type: 'asset', parent: '', group: true } },
  { kind: 'accounts', id: 'cashGroup', data: { id: 'cashGroup', code: '111', name: 'النقدية', type: 'asset', parent: '', group: true } },
  { kind: 'accounts', id: 'cA', data: { id: 'cA', code: '112001', name: 'أبو خالد', type: 'asset', parent: 'customers', group: false, phone: '0933111222' } },
  { kind: 'accounts', id: 'box_s', data: { id: 'box_s', code: '1115', name: 'صندوق المندوب: سليم', type: 'asset', parent: 'cashGroup', group: false, repBox: 'سليم' } },
  { kind: 'invoices', id: 'iA', data: { id: 'iA', type: 'sale', no: 7, date: '2026-11-01', pay: 'credit', cashAcc: '', party: 'cA', cur: 'base', rate: '', lines: [{ item: 'itX', qty: 5, price: 1000 }], discount: 0, created: 1 } },
  { kind: 'vouchers', id: 'vA', data: { id: 'vA', type: 'receipt', no: 3, date: '2026-11-10', acc: 'cA', cashAcc: 'cash', amount: 1500, cur: 'base', rate: '', created: 2 } },
  { kind: 'settings', id: 'main', data: { company: 'شركة الاختبار', currency: 'ل.س' } },
];

module.exports = [
  {
    name: 'موبايل المحصّل: بيشوف زباينه بس مع قديش عليهن، وبيقبض دفعة على صندوقه — وصفحات البيع مسكّرة',
    fn: async base => {
      const p = await page(base, { cloud: SALIM, cloudOpts: { collector: { name: 'سليم', accounts: ['cA'] }, records: RECORDS } });
      // كان مندوب عادي قبل: عنده مواد وزباين تانيين — لازم ينمسحوا من موبايله
      await p.evaluate(() => {
        db.items.push({ id: 'it1', name: 'سكر', sellPrice: 1000, buyPrice: 900, openQty: 100 });
        db.accounts.push({ id: 'cB', code: '112002', name: 'زبون تاني', type: 'asset', parent: 'customers', group: false });
        save();
      });
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(600);
      assert.strictEqual(await p.evaluate(() => isCollector()), true);
      assert.strictEqual(await p.evaluate(() => db.items.length), 0, 'المواد لازم تنمسح من موبايل المحصّل');
      assert.strictEqual(await p.evaluate(() => db.accounts.some(a => a.id === 'cB')), false, 'الزبون يلي مش إله لازم ينمسح');
      await p.go('#/');
      const home = await p.text();
      assert.match(home, /تحصيل الديون — سليم/);
      assert.match(home, /أبو خالد/);
      assert.match(home, /3,500/, 'عليه 5000 ناقص 1500');
      assert.doesNotMatch(home, /زبون تاني|فاتورة مبيع/);
      // صفحة فاتورة جديدة مسكّرة
      await p.go('#/invoice/new?type=sale');
      assert.match(p.url(), /#\/$/);
      // قبض دفعة: الزبون مختار، والمصاري بصندوقه
      await p.go('#/');
      await p.click('[data-act=pay][data-id=cA]'); await p.waitForTimeout(200);
      assert.strictEqual(await p.evaluate(() => document.querySelector('#dlg [name=acc]').value), 'cA');
      await p.fill('#dlg [name=amount]', '2000');
      await p.click('#dlg button.pri'); await p.waitForTimeout(300);
      const v = await p.evaluate(() => db.vouchers.find(x => x.amount === 2000));
      assert.ok(v, 'انحفظ السند');
      assert.strictEqual(v.cashAcc, 'box_s'); assert.strictEqual(v.rep, 'سليم'); assert.strictEqual(v.acc, 'cA');
      // إيصال الواتساب فيه قديش باقي (المحصّل بيعرف الرصيد)
      assert.match(await p.evaluate(id => waVoucherText(db.vouchers.find(x => x.id === id)), v.id), /الباقي عليكم: 1,500/);
      await p.closeDlg();
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      assert.ok(p.cloud.pushed.some(r => r.kind === 'vouchers' && r.id === v.id), 'السند ارتفع');
      assert.ok(!p.cloud.pushed.some(r => r.kind === 'items' || r.kind === 'accounts'), 'ما بيرفع غير سنداته');
      // كشف الحساب
      await p.go('#/');
      await p.click('[data-act=st][data-id=cA]'); await p.waitForTimeout(200);
      const st = await p.text('#dlg');
      assert.match(st, /كشف حساب — أبو خالد/); assert.match(st, /1,500/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'المدير: طلب تفعيل ← «💰 كمحصّل ديون» ← بيختار الزباين وبيتفعّل الموبايل بقائمتهن',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { requests: [{ user_id: 'u-salim', name: 'سليم', approved: false }] } });
      await p.evaluate(() => {
        db.accounts.push({ id: 'cA', code: '112001', name: 'أبو خالد', type: 'asset', parent: 'customers', group: false },
          { id: 'cB', code: '112002', name: 'أم علي', type: 'asset', parent: 'customers', group: false },
          { id: 'cC', code: '112003', name: 'محل النور', type: 'asset', parent: 'customers', group: false });
        save(); Cloud.posNotify();
      });
      await p.waitForTimeout(400);
      await p.click('#posReqBar [data-a=coll]'); await p.waitForTimeout(200);
      assert.match(await p.text('#dlg'), /لا يصل إلى جهازه غيرهم/);
      await p.check('#dlg input[value=cA]'); await p.check('#dlg input[value=cC]');
      assert.match(await p.text('#dlg'), /المحدد: 2 زبون/);
      await p.click('#dlg button.pri'); await p.waitForTimeout(400);
      assert.deepStrictEqual(p.cloud.collApproved.map(x => [x.p_user, x.p_accounts]), [['u-salim', ['cA', 'cC']]]);
      assert.ok(await p.evaluate(() => db.accounts.some(a => a.repBox === 'سليم')), 'انعمل صندوق لسليم');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'مندوب عادي (بلا جدول المحصّلين أو مش محصّل): ما بيتغيّر شي',
    fn: async base => {
      const p = await page(base, { cloud: REP });
      await p.evaluate(() => { db.items.push({ id: 'it1', name: 'سكر', sellPrice: 1000, buyPrice: 900, openQty: 100 }); save(); });
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(400);
      assert.strictEqual(await p.evaluate(() => isCollector()), false);
      assert.strictEqual(await p.evaluate(() => db.items.length), 1);
      assert.match(await p.text(), /نقطة البيع/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
