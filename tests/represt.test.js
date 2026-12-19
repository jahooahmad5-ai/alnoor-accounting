'use strict';
// فاتورة المندوب: بلا حساب الزبون، بس «قديش باقي من هالفاتورة» — عليه أو إله (زيادة دفعة)
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const setup = p => p.evaluate(() => {
  db.accounts.push({ id: 'repbox_1', code: '1113', name: 'صندوق المندوب: محمد', type: 'asset', parent: 'cashGroup', group: false, repBox: 'محمد' },
    { id: 'cust1', code: '112001', name: 'أحمد', type: 'asset', parent: 'customers', group: false });
  db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 900, openQty: 50 });
  const inv = (id, pay) => {
    db.invoices.push({ id, type: 'sale', no: id, date: today(), pay: 'credit', cashAcc: '', party: 'cust1', cur: 'base', rate: '', rep: 'محمد', lines: [{ item: 'it1', qty: 3, price: 1000 }], discount: 0, created: 1 });
    if (pay) db.vouchers.push({ id: 'v' + id, type: 'receipt', no: 'v' + id, date: today(), acc: 'cust1', cashAcc: 'repbox_1', amount: pay, inv: id, rep: 'محمد', cur: 'base', rate: '', created: 2 });
  };
  inv('a', 1000); inv('b', 3500); inv('c', 3000);
  save();
});
// نصوص الإيصال (اللي بينكتب عالصورة)
const receiptText = (p, id) => p.evaluate(id => {
  const out = [], f = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { out.push(String(t)); return f.call(this, t, ...r); };
  try { Receipt.build(db.invoices.find(i => i.id === id)); } finally { CanvasRenderingContext2D.prototype.fillText = f; }
  return out.join(' | ');
}, id);

module.exports = [
  {
    name: 'الزبون العام: الإيصال والواتساب بيبيّنوا مجموع الفاتورة بس — بلا حساب قديم ولا دفعة ولا رصيد',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(() => {
        ensureWalkin();
        const w = customers().find(a => isWalkin(a.id));
        db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 900, openQty: 50 });
        // رصيد قديم عالزبون العام (من بيانات قديمة) — ما لازم يبين
        db.vouchers.push({ id: 'vo', type: 'receipt', no: 'vo', date: daysAgo(3), acc: w.id, cashAcc: 'cash', amount: 36660, cur: 'base', rate: '', created: 1 });
        db.invoices.push({ id: 'w1', type: 'sale', no: 'w1', date: today(), pay: 'cash', cashAcc: 'cash', party: w.id, cur: 'base', rate: '', lines: [{ item: 'it1', qty: 11, price: 1000 }], discount: 0, created: 5 });
        save();
      });
      const r = await receiptText(p, 'w1');
      assert.match(r, /مجموع الفاتورة/); assert.match(r, /11,000/);
      assert.doesNotMatch(r, /الحساب القديم|كامل الحساب|الدفعة|رصيد الحساب|36,660/);
      const wa = await p.evaluate(() => waInvoiceText(db.invoices.find(i => i.id === 'w1')));
      assert.doesNotMatch(wa, /الحساب القديم|رصيد الحساب|36,660/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'المندوب: الواتساب والإيصال بيبيّنوا قديش باقي من هالفاتورة (عليه / إله / مدفوعة كاملة) بلا رصيد الزبون',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await setup(p);
      const wa = id => p.evaluate(id => waInvoiceText(db.invoices.find(i => i.id === id)), id);
      assert.match(await wa('a'), /الدفعة: 1,000[\s\S]*الباقي عليكم من هذه الفاتورة: 2,000/);
      assert.match(await wa('b'), /الباقي لكم \(زيادة دفعة\): 500/);
      assert.match(await wa('c'), /الفاتورة مدفوعة كاملة/);
      assert.doesNotMatch(await wa('a'), /الحساب القديم|رصيد الحساب/);
      const ra = await receiptText(p, 'a');
      assert.match(ra, /الباقي عليه من هذه الفاتورة/); assert.match(ra, /2,000/); assert.doesNotMatch(ra, /الحساب القديم/);
      assert.match(await receiptText(p, 'b'), /الباقي له \(زيادة دفعة\)/);
      assert.doesNotMatch(await receiptText(p, 'c'), /الباقي/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'شاشة الفاتورة: تحت الدفعة بيطلع «باقي عليه» أو «إله زيادة»',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/invoice/new?type=sale');
      await p.click('#dlg >> text=أحمد'); await p.waitForTimeout(300);
      await p.fill('#scanIn', 'سكر'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      await p.fill('[name=payment]', '400'); await p.waitForTimeout(200);
      assert.strictEqual(await p.textContent('#payRest'), 'باقي عليه 600');
      await p.fill('[name=payment]', '1500'); await p.waitForTimeout(200);
      assert.strictEqual(await p.textContent('#payRest'), 'له زيادة 500');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'الحسم بالعملة القديمة: بشاشة الفاتورة، وبالواتساب، وبالإيصال',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.evaluate(() => { db.settings.showOld = '1'; db.invoices.find(i => i.id === 'a').discount = 200; save(); });
      assert.match(await p.evaluate(() => waInvoiceText(db.invoices.find(i => i.id === 'a'))), /الحسم: 200 \(بالقديم 20,000\)/);
      assert.match(await receiptText(p, 'a'), /بالقديم: حسم 20,000/);
      await p.go('#/invoice/new?type=sale');
      await p.click('#dlg >> text=أحمد'); await p.waitForTimeout(300);
      await p.fill('#scanIn', 'سكر'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      await p.click('[data-act=more]'); await p.fill('[name=discount]', '150'); await p.waitForTimeout(200);
      assert.strictEqual(await p.textContent('#discOld'), 'الحسم بالقديم: 15,000');
      assert.match(await p.textContent('#moreSum'), /حسم 150 \(15,000 قديم\)/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'المندوب ما بيقدر يضيف زبون جديد (لا من الفاتورة ولا من نافذة اختيار العميل)، والمدير بيقدر',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await setup(p);
      await p.go('#/invoice/new?type=sale'); await p.waitForTimeout(300);
      const n0 = await p.evaluate(() => db.accounts.length);
      assert.strictEqual(await p.evaluate(() => !!document.querySelector('#ppNew')), false);
      await p.fill('#ppQ', 'زبون مو موجود'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => !!document.querySelector('[data-act=newParty]')), false);
      assert.strictEqual(await p.evaluate(() => db.accounts.length), n0);
      assert.match(await p.textContent('#toast'), /لا يمكن إضافة زبون جديد/);
      const o = await page(base, { cloud: OWNER });
      await setup(o);
      await o.go('#/invoice/new?type=sale'); await o.waitForTimeout(300);
      assert.strictEqual(await o.evaluate(() => !!document.querySelector('#ppNew')), true);
      assert.deepStrictEqual(p.errors, []); assert.deepStrictEqual(o.errors, []);
    },
  },
  {
    name: 'موبايل المدير: فواتير وسندات المندوب على زبون ما وصله بتنعمللها «حساب غير معروف» بنفس الرقم (مش «زبون عام») — والدين ظاهر لحاله',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.evaluate(async () => {
        await Cloud.sync(true);
        db.invoices.push({ id: 'x1', type: 'sale', no: '9', date: today(), pay: 'credit', cashAcc: '', party: 'ghost', cur: 'base', rate: '', rep: 'محمد', lines: [{ item: 'it1', qty: 2, price: 1000 }], discount: 0, created: 5 });
        db.vouchers.push({ id: 'y1', type: 'receipt', no: '9', date: today(), acc: 'ghost', cashAcc: 'repbox_1', amount: 500, inv: 'x1', rep: 'محمد', cur: 'base', rate: '', created: 6 });
        save();
      });
      await p.go('#/invoices'); await p.waitForTimeout(300);
      const r = await p.evaluate(() => ({ party: db.invoices.find(i => i.id === 'x1').party, acc: db.vouchers.find(v => v.id === 'y1').acc, a: db.invoices.find(i => i.id === 'a').party,
        ghost: (g => g && { name: g.name, parent: g.parent, restored: !!g.restored })(acc('ghost')), bal: partyBal(acc('ghost')), inDebts: debtors().some(d => d.a.id === 'ghost'), walkin: partyBal(ensureWalkin()) }));
      assert.deepStrictEqual(r, { party: 'ghost', acc: 'ghost', a: 'cust1', ghost: { name: 'حساب غير معروف — من المندوب محمد', parent: 'customers', restored: true }, bal: 1500, inDebts: true, walkin: 0 });
      assert.match(await p.textContent('#toast'), /حساب غير معروف/);
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(200);
      assert.ok(p.cloud.pushed.some(x => x.kind === 'accounts' && x.id === 'ghost' && x.data.restored), 'الحساب الجديد بيرتفع للسحابة (وبيوصل للأجهزة التانية)');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المندوب: الزباين اللي ضافهن هو (مش بالسحابة) بينشالوا بعد التنزيل، وفواتيره عليهن ما بتنتقل على «زبون عام»',
    fn: async base => {
      const p = await page(base, { cloud: { ...REP, fullPull1: 1 }, ls: { daftar_rep_name: 'محمد' } });
      const acc = (id, parent, name, x = {}) => ({ kind: 'accounts', id, deleted: false, updated_at: '2026-01-01T00:00:00Z', data: { id, code: id, name, type: 'asset', parent, group: false, ...x } });
      const rows = [acc('customers', null, 'العملاء', { group: true }), acc('cust1', 'customers', 'أحمد'), acc('walkin', 'customers', 'زبون عام', { walkin: true })];
      await p.route(/rest\/v1\/records\?company_id/, r => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }) : r.fallback());
      await p.evaluate(() => {
        db.accounts.push({ id: 'cust1', code: '112001', name: 'أحمد', type: 'asset', parent: 'customers', group: false },
          { id: 'newc', code: '112009', name: 'زبون ضافه المندوب', type: 'asset', parent: 'customers', group: false });
        db.invoices.push({ id: 'z1', type: 'sale', no: '1', date: today(), pay: 'credit', cashAcc: '', party: 'newc', cur: 'base', rate: '', rep: 'محمد', lines: [], discount: 0, created: 1 });
        save();
      });
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      const r = await p.evaluate(() => [db.accounts.some(a => a.id === 'newc'), db.accounts.some(a => a.id === 'cust1'), db.invoices.find(i => i.id === 'z1').party]);
      assert.deepStrictEqual(r, [false, true, 'newc'], 'الفاتورة بتضل على رقم الزبون — المدير بيعمل «حساب غير معروف» بنفس الرقم');
      assert.ok(!p.cloud.pushed.some(x => x.kind === 'invoices' && x.id === 'z1' && x.data.party === 'walkin'), 'ما في نقل على «زبون عام»');
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
