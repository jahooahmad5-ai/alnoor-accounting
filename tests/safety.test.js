'use strict';
// حماية البيانات: تنبيه إذا في شغل ما ارتفع من أكتر من ساعة، و«آخر شي وصل من موبايل المندوب» عند المدير
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const H = 36e5;
const inv = { id: 'x1', type: 'sale', no: 1, date: '2026-12-01', created: 1, pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [], discount: 0, rep: 'محمد' };

module.exports = [
  {
    name: 'موبايل المندوب: فاتورة ما وصلت للمدير من ساعتين ← تنبيه واضح تحت مع زر مزامنة، وبيختفي لما ترتفع',
    fn: async base => {
      const p = await page(base, { cloud: { ...REP, dirty: { 'invoices/x1': Date.now() - 2 * H } }, ls: { daftar_rep_name: 'محمد' }, cloudOpts: { failPush: true } });
      await p.evaluate(i => { db.invoices.push(i); }, inv);
      await p.evaluate(() => Cloud.sync()); await p.waitForTimeout(400);
      assert.match(await p.text('#staleBar'), /يوجد 1 فاتورة\/سند لم تصل إلى المدير منذ 2 ساعة/);
      // النت رجع ← انرفعت ← بيختفي
      await p.unroute(/supabase\.co/); await p.route(/supabase\.co/, r => r.fulfill({ status: 201, contentType: 'application/json', body: '[]' }));
      await p.click('#staleBar [data-a=sync]'); await p.waitForTimeout(800);
      assert.strictEqual(await p.locator('#staleBar').count(), 0);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'تغيير جديد (أقل من ساعة) ما بيطلّع تنبيه — والتعديل التاني على نفس الفاتورة ما بيصفّر الوقت',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { failPush: true } });
      await p.evaluate(i => { db.invoices.push({ ...i, rep: undefined }); save(); }, inv);
      await p.evaluate(() => Cloud.sync()); await p.waitForTimeout(300);
      assert.strictEqual(await p.locator('#staleBar').count(), 0);
      const t1 = await p.evaluate(() => JSON.parse(localStorage.getItem('daftar-cloud-v1')).dirty['invoices/x1']);
      await p.waitForTimeout(50);
      await p.evaluate(() => { db.invoices[0].note = 'تعديل'; save(); });
      const t2 = await p.evaluate(() => JSON.parse(localStorage.getItem('daftar-cloud-v1')).dirty['invoices/x1']);
      assert.ok(t1 > 1 && t1 === t2, `${t1} ${t2}`);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المدير: تحت صندوق المندوب «آخر شي وصل من موبايله» (أحمر إذا أكتر من 6 ساعات)',
    fn: async base => {
      for (const [ago, re, red] of [[20 * 6e4, /آخر ما وصل من جهازه: منذ 20 دقيقة/, false], [9 * H, /منذ 9 ساعة/, true]]) {
        const p = await page(base, { cloud: OWNER, cloudOpts: { requests: [{ user_id: 'u-rep', name: 'محمد', approved: true }], repSeen: new Date(Date.now() - ago).toISOString() } });
        await p.evaluate(() => { db.accounts.push({ id: 'repbox_1', code: '1113', name: 'صندوق المندوب: محمد', type: 'asset', parent: 'cashGroup', group: false, repBox: 'محمد' }); save(); });
        await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500); await p.evaluate(() => route());
        await p.waitForTimeout(200);
        assert.match(await p.text('.rep-seen'), re);
        assert.strictEqual(await p.locator('.rep-seen.bad').count(), red ? 1 : 0);
        assert.deepStrictEqual(p.errors, []);
      }
    },
  },
];
