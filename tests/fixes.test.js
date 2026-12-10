'use strict';
// تصليحات المراجعة: السند ما بيتغيّر قبل الحفظ، حدود الحسم، تعديلات الفاتورة يلي كانت تضيع، الدولار بلا سعر صرف، والمسودة القديمة
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const seed = p => p.evaluate(() => {
  db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 800, openQty: 100, openCost: 800 });
  db.accounts.push({ id: 'c1', code: '112001', name: 'أحمد', type: 'asset', parent: 'customers', group: false },
    { id: 's1', code: '211001', name: 'المورد', type: 'liability', parent: 'suppliers', group: false });
  save();
});
// فاتورة جديدة من مسودة (متل ما البرنامج بيرجّعها بعد ما ينسكّر)
const openDraft = async (p, type, lines, inv) => {
  await p.evaluate(x => { leaveGuard = null; localStorage.setItem('daftar_draft_' + x.type, JSON.stringify({ lines: x.lines, payment: '', inv: { date: today(), pay: 'credit', cashAcc: 'cash', ...x.inv }, at: Date.now() })); }, { type, lines, inv });
  await p.go('#/invoices'); await p.asReload(); await p.go('#/invoice/new?type=' + type); await p.closeDlg();
};

module.exports = [
  {
    name: 'السند: الكتابة بالشاشة ما بتغيّر السند المحفوظ إلا بـ«حفظ» — وتغيير نوعه بياخد رقم جديد',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await seed(p);
      await p.evaluate(() => {
        db.vouchers.push({ id: 'v1', type: 'receipt', no: 15, date: today(), acc: 'c1', cashAcc: 'cash', amount: 500, cur: 'base', rate: '', note: '', created: 1 },
          { id: 'v2', type: 'payment', no: 15, date: today(), acc: 's1', cashAcc: 'cash', amount: 100, cur: 'base', rate: '', note: '', created: 2 });
        db.seq.payment = 15; save();
      });
      await p.go('#/voucher/v1');
      await p.fill('[name=amount]', '50000'); await p.dispatchEvent('[name=amount]', 'input');
      assert.strictEqual(await p.evaluate(() => db.vouchers.find(v => v.id === 'v1').amount), 500, 'قبل الحفظ ما لازم يتغيّر');
      await p.go('#/vouchers');
      await p.click('#lvDel'); await p.waitForTimeout(300); // «تراجع عن التعديلات»
      await p.evaluate(() => save());
      assert.strictEqual(await p.evaluate(() => db.vouchers.find(v => v.id === 'v1').amount), 500, 'رجعت بلا حفظ ← بيضل 500');
      // الحفظ بيمشي عادي
      await p.go('#/voucher/v1');
      await p.fill('[name=amount]', '700'); await p.dispatchEvent('[name=amount]', 'input');
      await p.click('[data-act=save]'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => db.vouchers.find(v => v.id === 'v1').amount), 700);
      // قبض ← دفع: رقم جديد من سلسلة الدفع (مش 15 المكرر)
      await p.go('#/voucher/v1');
      await p.click('[data-act=type][data-id=payment]'); await p.waitForTimeout(150);
      await p.click('[data-act=save]'); await p.waitForTimeout(300);
      const v = await p.evaluate(() => db.vouchers.find(x => x.id === 'v1'));
      assert.strictEqual(v.type, 'payment');
      assert.notStrictEqual(v.no, 15, 'ما لازم يتكرر رقم سند الدفع 15');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'الحسم: أكبر من الفاتورة أو بالسالب ← ما بتنحفظ (شراء ومبيع)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await seed(p);
      const n0 = await p.evaluate(() => db.invoices.length);
      for (const [type, party, disc] of [['purchase', 's1', 1500], ['purchase', 's1', -200], ['sale', 'c1', 5000]]) {
        await openDraft(p, type, [{ item: 'it1', qty: 1, price: 1000 }], { party, discount: disc });
        await p.click('[data-act=save]'); await p.waitForTimeout(400);
        assert.strictEqual(await p.evaluate(() => db.invoices.length), n0, `${type} بحسم ${disc} ما لازم تنحفظ`);
        await p.evaluate(() => { leaveGuard = null; });
      }
      await openDraft(p, 'purchase', [{ item: 'it1', qty: 1, price: 1000 }], { party: 's1', discount: 1000 });
      await p.click('[data-act=save]'); await p.waitForTimeout(400);
      assert.strictEqual(await p.evaluate(() => db.invoices.length), n0 + 1, 'حسم قد الفاتورة بالضبط مسموح');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'فاتورة محفوظة: تغيير سعر الصرف أو الصندوق بيعتبر تعديل ما انحفظ (ما بيضيع بلا تنبيه)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await seed(p);
      await p.evaluate(() => {
        db.accounts.push({ id: 'cash2', code: '1112', name: 'صندوق تاني', type: 'asset', parent: 'cashGroup', group: false });
        db.invoices.push({ id: 'fx1', type: 'purchase', no: 1, date: today(), pay: 'credit', cashAcc: '', party: 's1', cur: 'fx', rate: 13000, lines: [{ item: 'it1', qty: 1, price: 2 }], discount: 0, created: 1 },
          { id: 'cs1', type: 'sale', no: 2, date: today(), pay: 'cash', cashAcc: 'cash', party: 'c1', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 1, price: 1000 }], discount: 0, created: 2 });
        save();
      });
      await p.go('#/invoice/fx1');
      assert.strictEqual(await p.evaluate(() => leaveGuard.dirty()), false, 'لسا ما تغيّر شي');
      await p.evaluate(() => { const r = document.querySelector('[name=rate]'); r.value = '15000'; r.dispatchEvent(new Event('input', { bubbles: true })); });
      assert.strictEqual(await p.evaluate(() => leaveGuard.dirty()), true, 'تغيير سعر الصرف = تعديل');
      await p.evaluate(() => { leaveGuard = null; });
      await p.go('#/invoice/cs1');
      assert.strictEqual(await p.evaluate(() => leaveGuard.dirty()), false);
      await p.evaluate(() => { const s = document.querySelector('[name=cashAcc]'); s.value = 'cash2'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      assert.strictEqual(await p.evaluate(() => leaveGuard.dirty()), true, 'تغيير الصندوق = تعديل');
      await p.evaluate(() => { leaveGuard = null; });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'دولار بلا سعر صرف: ما بتتحوّل الفاتورة للدولار (والسعر بالليرة ما بينحسب دولار)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await seed(p);
      await p.evaluate(() => { db.settings.rate = ''; save(); });
      await p.go('#/invoice/new?type=purchase'); await p.closeDlg();
      // نافذة سعر الصرف بتطلع — الفحص بيكبس «موافق» عليها فاضية ← ما بتتغيّر العملة
      await p.evaluate(() => { const s = document.querySelector('[name=cur]'); s.value = 'fx'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      await p.waitForTimeout(200);
      assert.strictEqual(await p.evaluate(() => document.querySelector('[name=cur]').value), 'base');
      await p.evaluate(() => { leaveGuard = null; });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'مسودة تعديلات قديمة: إذا الفاتورة انعدّلت من جهاز تاني بعدها ما بترجع فوق التعديل الجديد',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await seed(p);
      await p.evaluate(() => {
        db.invoices.push({ id: 'e1', type: 'sale', no: 3, date: today(), pay: 'credit', cashAcc: '', party: 'c1', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 5, price: 1000 }], discount: 0, created: 1 });
        save();
        // مسودة انعملت على نسخة قديمة من الفاتورة
        localStorage.setItem('daftar_draft_edit_e1', JSON.stringify({ lines: [{ item: 'it1', qty: 9, price: 1000 }], payment: '', inv: { date: today(), pay: 'credit', party: 'c1' }, at: Date.now(), base: 'نسخة قديمة' }));
      });
      await p.go('#/invoice/e1'); await p.waitForTimeout(400);
      const qty = await p.evaluate(() => document.querySelector('.ln-card [data-f=qty]').value);
      assert.strictEqual(String(qty), '5', 'لازم تبيّن الفاتورة متل ما هي هلق (5) مش المسودة القديمة (9)');
      assert.strictEqual(await p.evaluate(() => localStorage.getItem('daftar_draft_edit_e1')), null);
      await p.evaluate(() => { leaveGuard = null; });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'تصليح سعر الشراء من التقرير: بيسأل قبل ما يعدّل فواتير «شراء المواد السالبة» — «إلغاء» بيعدّل البطاقة بس',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, dialog: 'dismiss' });
      await p.evaluate(() => {
        db.items.push({ id: 'au', code: '1', name: 'سكر', sellPrice: 1000 }); fillPrices(db.items[db.items.length - 1]);
        db.invoices.push({ id: 's1', type: 'sale', no: '1', date: daysAgo(2), pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'au', qty: 10, price: 1000 }], discount: 0, created: 1 });
        db.invoices.push({ id: 'nb', type: 'purchase', early: true, no: 1, date: daysAgo(2), pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'au', qty: 10, price: 800 }], discount: 0, created: 0 });
        save();
      });
      await p.go('#/report/autobuy');
      await p.fill('[data-buy=au]', '900'); await p.click('[data-act=fixbuy][data-id=au]'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => [db.items.find(i => i.id === 'au').buyPrice, db.invoices.find(i => i.id === 'nb').lines[0].price]);
      assert.deepStrictEqual(r, [900, 800], 'البطاقة تعدّلت، والفاتورة القديمة ما انلمست');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'السند: الطلعة وفيه تعديلات ما انحفظت بتسأل — «تراجع» بيرجّعه متل ما كان، و«حفظ» بيحفظ وبيكمّل',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await seed(p);
      await p.evaluate(() => { db.vouchers.push({ id: 'v1', type: 'receipt', no: 4, date: today(), acc: 'c1', cashAcc: 'cash', amount: 500, cur: 'base', rate: '', note: '', created: 1 }); save(); });
      const dlgTitle = () => p.evaluate(() => { const d = document.getElementById('dlg'); return d.open ? d.querySelector('h3').textContent : ''; });
      // بلا تعديل: ما في سؤال
      await p.go('#/voucher/v1'); await p.go('#/vouchers');
      assert.strictEqual(await dlgTitle(), ''); assert.match(p.url(), /#\/vouchers$/);
      // تعديل ← طلعة ← سؤال ← تراجع
      await p.go('#/voucher/v1');
      await p.fill('[name=amount]', '900'); await p.dispatchEvent('[name=amount]', 'input');
      await p.go('#/vouchers');
      assert.match(await dlgTitle(), /لم يُحفظ السند بعد/);
      assert.match(p.url(), /#\/voucher\/v1/, 'لسا عالسند لحتى تختار');
      await p.click('#lvDel'); await p.waitForTimeout(300);
      assert.match(p.url(), /#\/vouchers$/);
      assert.strictEqual(await p.evaluate(() => db.vouchers.find(v => v.id === 'v1').amount), 500);
      // تعديل ← طلعة ← حفظ
      await p.go('#/voucher/v1');
      await p.fill('[name=note]', 'دفعة أولى'); await p.dispatchEvent('[name=note]', 'input');
      await p.go('#/');
      await p.click('#lvSave'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => db.vouchers.find(v => v.id === 'v1').note), 'دفعة أولى');
      assert.doesNotMatch(p.url(), /voucher/);
      // سند جديد فيه مبلغ وما انحفظ
      await p.go('#/voucher/new?type=receipt');
      await p.fill('[name=amount]', '300'); await p.dispatchEvent('[name=amount]', 'input');
      await p.go('#/vouchers');
      assert.match(await dlgTitle(), /لم يُحفظ السند بعد/);
      await p.click('#lvDel'); await p.waitForTimeout(300);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
