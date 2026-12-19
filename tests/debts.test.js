'use strict';
// الديون: أرصدة الزباين المديونين، أعمار الديون (الدفعات بتسدّ الأقدم أول)، موعد السداد وسقف الدين، القبض والتذكير
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const setup = p => p.evaluate(() => {
  db.settings.waMode = 'text';
  db.settings.waAutoDirect = '0'; // «اسألني أول مرة» (التلقائي إله فحص لحاله)
  window.open = u => { (window.__opened = window.__opened || []).push(decodeURIComponent(u)); };
  db.items.push({ id: 'it1', name: 'سكر', sellPrice: 1000, buyPrice: 900, openQty: 1000 });
  const c = (id, name, phone) => db.accounts.push({ id, code: '1120' + id, name, type: 'asset', parent: 'customers', group: false, phone });
  c('c1', 'أحمد', '0933123456'); c('c2', 'سمير', ''); c('c3', 'خالد', '');
  const inv = (id, party, qty, d) => db.invoices.push({ id, type: 'sale', no: id, date: daysAgo(d), pay: 'credit', cashAcc: '', party, cur: 'base', rate: '', lines: [{ item: 'it1', qty, price: 1000 }], discount: 0, created: d });
  // أحمد: 5000 قبل 100 يوم، 3000 قبل 40 يوم، 2000 قبل 5 أيام، ودفع 6000 → باقي 4000: 2000 (40 يوم) + 2000 (5 أيام)
  inv('i1', 'c1', 5, 100); inv('i2', 'c1', 3, 40); inv('i3', 'c1', 2, 5);
  db.vouchers.push({ id: 'v1', type: 'receipt', no: 1, date: daysAgo(10), acc: 'c1', cashAcc: 'cash', amount: 6000, cur: 'base', rate: '', created: 1 });
  // سمير: 1000 قبل يومين، ما دفع
  inv('i4', 'c2', 1, 2);
  // خالد: مسدّد بالكامل
  inv('i5', 'c3', 1, 20);
  db.vouchers.push({ id: 'v2', type: 'receipt', no: 2, date: daysAgo(1), acc: 'c3', cashAcc: 'cash', amount: 1000, cur: 'base', rate: '', created: 2 });
  save();
});

module.exports = [
  {
    name: 'صفحة الديون: بس المديونين، والمبالغ وأعمار الديون صح (الدفعة بتسدّ الأقدم أول)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      const info = await p.evaluate(() => debtors().map(d => ({ id: d.a.id, bal: d.bal, age: d.age, ages: d.ages, lastPay: d.lastPay === daysAgo(10) })));
      assert.deepStrictEqual(info.map(x => x.id).sort(), ['c1', 'c2'], 'خالد مسدّد ما لازم يطلع');
      const a = info.find(x => x.id === 'c1');
      assert.strictEqual(a.bal, 4000);
      assert.strictEqual(a.age, 40, 'أقدم دين باقي عمره 40 يوم (يلي قبل 100 يوم انسدّ)');
      assert.deepStrictEqual(a.ages, [2000, 2000, 0, 0]);
      assert.strictEqual(a.lastPay, true);
      await p.go('#/debts');
      const t = await p.text();
      assert.match(t, /إجمالي الديون لنا 5,000/);
      assert.match(t, /عدد المديونين 2/);
      // المبالغ بالعملة القديمة تحت الإجمالي
      await p.evaluate(() => { db.settings.showOld = '1'; db.settings.oldFactor = '100'; });
      await p.go('#/'); await p.go('#/debts');
      assert.match(await p.text('.kpi.p'), /5,000.*بالقديم 500,000/);
      await p.evaluate(() => { db.settings.showOld = ''; });
      await p.go('#/'); await p.go('#/debts');
      assert.doesNotMatch(await p.text('.kpi.p'), /بالقديم/);
      assert.match(t, /أحمد/); assert.match(t, /سمير/); assert.doesNotMatch(t, /خالد/);
      assert.match(t, /سمير.*لم يدفع/);
      // فلتر «أكتر من ٣٠ يوم»
      await p.go('#/debts?f=30');
      const t2 = await p.text();
      assert.match(t2, /أحمد/); assert.doesNotMatch(t2, /سمير 1,000/);
      // القائمة بالقائمة الجانبية
      assert.strictEqual(await p.evaluate(() => document.querySelector('#nav a[data-r=debts]').classList.contains('on')), true);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'قبض دفعة من صفحة الديون: سند قبض للزبون، والدين بينقص ومنرجع عالديون',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/debts');
      await p.click('[data-act=pay][data-id=c2]'); await p.waitForTimeout(200);
      assert.strictEqual(await p.evaluate(() => document.querySelector('#dlg [name=acc]').value), 'c2', 'الزبون لازم يكون مختار لحاله');
      await p.fill('#dlg [name=amount]', '1000');
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(400);
      await p.closeDlg();
      assert.match(await p.evaluate(() => location.hash), /^#\/debts/);
      const v = await p.evaluate(() => db.vouchers.filter(x => x.acc === 'c2').map(x => [x.type, x.amount]));
      assert.deepStrictEqual(v, [['receipt', 1000]]);
      assert.doesNotMatch(await p.text(), /سمير/, 'سمير سدّد — ما لازم يضل بالديون');
    },
  },
  {
    name: 'موعد السداد وسقف الدين: بينحفظو عالزبون، وبيطلعو بالفلاتر والرئيسية والفاتورة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/debts');
      await p.click('[data-act=setup][data-id=c1]'); await p.waitForTimeout(200);
      await p.fill('#dlg [name=promise]', await p.evaluate(() => today()));
      await p.fill('#dlg [name=limit]', '3000');
      await p.fill('#dlg [name=promiseNote]', 'بيدفع آخر الشهر');
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(300);
      const a = await p.evaluate(() => { const x = acc('c1'); return [x.limit, x.promiseNote, x.promise === today()]; });
      assert.deepStrictEqual(a, [3000, 'بيدفع آخر الشهر', true]);
      let t = await p.text();
      assert.match(t, /وعد يدفع اليوم/); assert.match(t, /تجاوز السقف/); assert.match(t, /بيدفع آخر الشهر/);
      await p.go('#/debts?f=limit'); t = await p.text();
      assert.match(t, /أحمد/); assert.doesNotMatch(t, /سمير 1,000/);
      await p.go('#/debts?f=due'); assert.match(await p.text(), /أحمد/);
      await p.go('#/'); assert.match(await p.text(), /1 زبون موعد دفعتهم اليوم/);
      // الفاتورة المفتوحة لأحمد بتحذّر من تجاوز السقف
      await p.go('#/invoice/i3'); await p.waitForTimeout(300);
      assert.match(await p.text(), /سيتجاوز سقف الدين/);
      // شيل الموعد
      await p.go('#/debts'); await p.click('[data-act=setup][data-id=c1]'); await p.waitForTimeout(200);
      await p.click('#pClr'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => acc('c1').promise), '');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'تذكير واتساب بالدين: الرصيد وتاريخ أقدم مبلغ',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/debts');
      await p.click('[data-act=wa][data-id=c1]'); await p.waitForTimeout(200);
      await p.click('#waGo'); await p.waitForTimeout(200);
      const o = await p.evaluate(() => window.__opened || []);
      assert.strictEqual(o.length, 1);
      assert.match(o[0], /^https:\/\/wa\.me\/963933123456\?text=/);
      assert.match(o[0], /4,000/); assert.match(o[0], /أقدم مبلغ مستحق/);
    },
  },
  {
    name: '➕ إضافة دين: «أعطيته مصاري» = سند دفع من الصندوق، «دين قديم» = قيد على رأس المال',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/debts');
      // أعطيته مصاري — لزبون مسدّد (خالد) من الزر فوق
      await p.click('.ph [data-act=add]'); await p.waitForTimeout(200);
      await p.selectOption('#dlg [name=acc]', 'c3');
      await p.fill('#dlg [name=amount]', '5000'); await p.fill('#dlg [name=note]', 'سلفة');
      assert.match(await p.text('#dEq'), /رصيده الآن: 0 ← بعد الإضافة: 5,000/);
      const refresh = v => p.evaluate(v => { db.settings.showOld = v; document.querySelector('#dlg form').dispatchEvent(new Event('input', { bubbles: true })); }, v);
      const old0 = await p.evaluate(() => db.settings.showOld);
      await refresh('');
      assert.doesNotMatch(await p.text('#dEq'), /بالقديم/, 'العملة القديمة مطفية ← ما بتطلع');
      assert.strictEqual(await p.text('#dOld'), '');
      await refresh('1');
      assert.strictEqual(await p.text('#dOld'), 'بالقديم: 500,000', 'المبلغ بالقديم تحت خانة المبلغ');
      assert.strictEqual(await p.evaluate(() => document.getElementById('dOld').previousElementSibling.name), 'amount', 'لازم يكون تحت خانة المبلغ دغري');
      assert.match(await p.text('#dEq'), /بعد الإضافة: 5,000 .*\(بالقديم 500,000\)/);
      await refresh(old0);
      const cash0 = await p.evaluate(() => partyBal(acc('cash')));
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(400);
      let r = await p.evaluate(() => ({ bal: partyBal(acc('c3')), cash: partyBal(acc('cash')), v: db.vouchers.filter(v => v.acc === 'c3' && v.type === 'payment').map(v => [v.amount, v.note]) }));
      assert.strictEqual(r.bal, 5000);
      assert.strictEqual(r.cash, cash0 - 5000, 'المصاري طلعت من الصندوق');
      assert.deepStrictEqual(r.v, [[5000, 'سلفة']]);
      assert.match(await p.text(), /خالد/, 'خالد صار عليه دين ← بيطلع بالديون');
      // دين قديم — من زر «➕ دين» على بطاقة سمير
      await p.click('[data-act=add][data-id=c2]'); await p.waitForTimeout(200);
      assert.strictEqual(await p.evaluate(() => document.querySelector('#dlg [name=acc]').value), 'c2');
      await p.selectOption('#dlg [name=kind]', 'old');
      assert.strictEqual(await p.isVisible('#dlg [name=cashAcc]'), false, 'الدين القديم ما إله صندوق');
      await p.fill('#dlg [name=amount]', '2500');
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(400);
      r = await p.evaluate(() => ({ bal: partyBal(acc('c2')), cash: partyBal(acc('cash')), e: db.entries.filter(e => e.lines.some(l => l.acc === 'c2')).map(e => e.lines.map(l => [l.acc, l.dr, l.cr])) }));
      assert.strictEqual(r.bal, 3500);
      assert.strictEqual(r.cash, cash0 - 5000, 'الدين القديم ما بيلمس الصندوق');
      assert.deepStrictEqual(r.e, [[['c2', 2500, 0], ['capital', 0, 2500]]]);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: '✅ تصفية الحساب: دفع كامل = سند قبض بالرصيد، ودفع أقل = الباقي حسم ممنوح والحساب صفر',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/debts');
      // سمير عليه 1000 ودفعهن كاملين
      await p.click('[data-act=settle][data-id=c2]'); await p.waitForTimeout(200);
      assert.strictEqual(await p.inputValue('#dlg [name=paid]'), '1000', 'المبلغ لازم يكون كامل الرصيد لحاله');
      assert.match(await p.text('#stInfo'), /دفع كل ما عليه/);
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(400);
      let r = await p.evaluate(() => ({ bal: partyBal(acc('c2')), v: db.vouchers.filter(v => v.acc === 'c2').map(v => [v.type, v.amount]), disc: !!acc('discAllowed') }));
      assert.strictEqual(r.bal, 0); assert.deepStrictEqual(r.v, [['receipt', 1000]]); assert.strictEqual(r.disc, false, 'ما في حسم ← ما لازم ينعمل حساب');
      // أحمد عليه 4000 دفع 3700 وسامحناه بـ 300
      await p.click('[data-act=settle][data-id=c1]'); await p.waitForTimeout(200);
      await p.fill('#dlg [name=paid]', '3700');
      assert.match(await p.text('#stInfo'), /الباقي 300/);
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(400);
      r = await p.evaluate(() => ({ bal: partyBal(acc('c1')), disc: partyBal(acc('discAllowed')), type: acc('discAllowed').type, recv: db.vouchers.filter(v => v.acc === 'c1' && (v.note || '').startsWith('تصفية')).map(v => v.amount) }));
      assert.deepStrictEqual(r, { bal: 0, disc: 300, type: 'expense', recv: [3700] });
      const t = await p.text();
      assert.doesNotMatch(t, /أحمد/); assert.doesNotMatch(t, /سمير/);
      assert.match(t, /لا توجد ديون/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'تصفية الحساب: مبلغ أكبر من يلي عليه ممنوع، وإذا لغى تأكيد المسامحة ما بينحفظ شي',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, dialog: 'dismiss' });
      await setup(p);
      await p.go('#/debts');
      const n0 = await p.evaluate(() => db.vouchers.length + db.entries.length);
      await p.click('[data-act=settle][data-id=c1]'); await p.waitForTimeout(200);
      await p.fill('#dlg [name=paid]', '5000'); await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(300);
      assert.match(await p.text('#toast'), /أكبر مما عليه/);
      await p.fill('#dlg [name=paid]', '1000'); await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => db.vouchers.length + db.entries.length), n0, 'لغى التأكيد ← ولا شي انحفظ');
      assert.strictEqual(await p.evaluate(() => partyBal(acc('c1'))), 4000);
    },
  },
  {
    name: 'المندوب ما بيقدر يفتح صفحة الديون',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await p.go('#/debts');
      assert.doesNotMatch(await p.text(), /إجمالي الديون/);
      assert.strictEqual(await p.evaluate(() => location.hash), '#/');
    },
  },
  {
    name: '➕ إضافة دين لزبون جديد انضاف من خانة البحث بنفس النافذة: بينحفظ (ما بيقول «اختر الزبون»)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/debts');
      await p.click('.ph [data-act=add]'); await p.waitForTimeout(200);
      await p.fill('#dlg .sx-in', 'محمد نور'); await p.waitForTimeout(100);
      await p.click('#dlg .sx-add'); await p.waitForTimeout(200);
      await p.selectOption('#dlg [name=kind]', 'old');
      await p.fill('#dlg [name=amount]', '4000');
      await p.click('#dlg footer .btn.pri'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => { const a = db.accounts.find(x => x.name === 'محمد نور'); return { open: document.getElementById('dlg').open, bal: a && partyBal(a) }; });
      assert.deepStrictEqual(r, { open: false, bal: 4000 });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'العملاء عالموبايل: زر «تعديل» ظاهر جوّا الشاشة (ما بيطلع برّا الجدول) وبيفتح النافذة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      await p.go('#/parties?t=c');
      const box = await p.locator('tr[data-name^="أحمد"] [data-act=edit]').boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'زر التعديل لازم يكون جوّا عرض الشاشة: ' + JSON.stringify(box));
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'ما في سحب لجنب');
      if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: true });
      await p.click('tr[data-name^="أحمد"] [data-act=edit]'); await p.waitForTimeout(200);
      assert.strictEqual(await p.inputValue('#dlg [name=name]'), 'أحمد');
    },
  },
  {
    name: '📤 تصدير الديون (بصفحة الديون): ملف PDF وملف Excel فيهن كل المديونين بالمشاركة (واتساب/Drive)، وتنزيل إذا ما في مشاركة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      // المشاركة: منلتقط الملف يلي كان رح يروح للواتساب أو Drive
      await p.evaluate(() => { window.__shared = []; navigator.canShare = () => true; navigator.share = async d => { window.__shared.push(d.files[0]); }; });
      await p.go('#/debts');
      assert.strictEqual(await p.locator('#view [data-act=export]').count(), 1, 'زر «تصدير الديون» لازم يكون بصفحة الديون');
      await p.click('#view [data-act=export]'); await p.waitForTimeout(300);
      assert.match(await p.locator('#dlg').innerText(), /2 زبون مدين — الإجمالي 5,000/);
      const shared = n => p.waitForFunction(k => window.__shared.length >= k, n, { timeout: 10000 });
      // PDF
      await p.click('#exPdf'); await shared(1);
      const pdf = await p.evaluate(async () => { const f = window.__shared[0]; const t = new TextDecoder('latin1').decode(await f.arrayBuffer()); return { name: f.name, type: f.type, head: t.slice(0, 8), pages: (t.match(/\/Count (\d+)/) || [])[1] }; });
      assert.match(pdf.name, /^ديون الزبائن — .+ \d{4}-\d{2}-\d{2}\.pdf$/);
      assert.deepStrictEqual([pdf.type, pdf.head, pdf.pages], ['application/pdf', '%PDF-1.4', '1']);
      // Excel: المديونين بس (خالد مسدّد ما بيطلع)، الأكبر أول، وسطر الإجمالي
      await p.click('#exXls'); await shared(2);
      const rows = await p.evaluate(async () => {
        const f = window.__shared[1], wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        return { name: f.name, sheet: wb.SheetNames[0], rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]).map(r => [r['الزبون'], r['الهاتف'] || '', r['الدين (ل.س)'], r['عمر الدين (يوم)'] ?? '']) };
      });
      assert.match(rows.name, /\.xlsx$/);
      assert.strictEqual(rows.sheet, 'ديون الزبائن');
      assert.deepStrictEqual(rows.rows, [['أحمد', '0933123456', 4000, 40], ['سمير', '', 1000, 2], ['الإجمالي', '', 5000, '']]);
      // المتصفح رفض المشاركة لأن التجهيز طوّل: الزر بيصير «الملف جاهز» والكبسة التانية بتبعته
      await p.evaluate(() => { let n = 0; navigator.share = async d => { if (!n++) { const e = new Error('no gesture'); e.name = 'NotAllowedError'; throw e; } window.__shared.push(d.files[0]); }; });
      await p.click('#exPdf'); await p.waitForTimeout(300);
      assert.match(await p.locator('#exPdf').innerText(), /الملف جاهز/);
      await p.click('#exPdf'); await shared(3);
      // متصفح بلا مشاركة ملفات (كمبيوتر): بينزل الملف (الاسم من رابط التنزيل نفسه — كروم بلا لغة UTF-8 بيسمّيه «download»)
      await p.evaluate(() => { navigator.canShare = undefined; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { (window.__dl = window.__dl || []).push(this.download); return c.call(this); }; });
      const dl = p.waitForEvent('download', { timeout: 10000 });
      await p.click('#exXls');
      const file = require('fs').readFileSync(await (await dl).path());
      assert.strictEqual(file.slice(0, 2).toString(), 'PK', 'ملف Excel (xlsx) صحيح');
      assert.match((await p.evaluate(() => window.__dl || []))[0] || '', /^ديون الزبائن — .+ \d{4}-\d{2}-\d{2}\.xlsx$/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
