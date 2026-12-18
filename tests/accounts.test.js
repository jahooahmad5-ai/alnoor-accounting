'use strict';
// حسابات الزباين والفواتير ما تتخربط: الحالات يلي طلعت بدراسة كانون الأول 2026
// (فاتورة آجلة على «زبون عام»، سند بلا تاريخ، سعر سالب، سقف الدين، حذف فاتورة إلها دفعة، استيراد أسماء مكررة، مرتجع الشراء)
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const base = p => p.evaluate(() => {
  const c = (id, name, extra) => db.accounts.push({ id, code: '1120' + id.replace(/\D/g, ''), name, type: 'asset', parent: 'customers', group: false, phone: '', ...(extra || {}) });
  c('c1', 'زبون أول'); c('c2', 'زبون تاني');
  db.accounts.push({ id: 's1', code: '2101', name: 'مورد أول', type: 'liability', parent: 'suppliers', group: false });
  db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 850, openQty: 500, openCost: 850 });
  db.items.push({ id: 'it2', code: '2', name: 'خدمة بلا سعر', sellPrice: '', buyPrice: '' });
  ensureWalkin(); save();
});
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
// فاتورة جديدة من مسودة (نفس طريقة باقي الفحوصات) وبعدين «حفظ»
const saveDraft = async (p, draft) => {
  await p.evaluate(x => { leaveGuard = null; const g = document.getElementById('dlg'); if (g.open) g.close(); localStorage.setItem('daftar_draft_sale', x); }, JSON.stringify({ at: Date.now(), payment: '', ...draft }));
  await p.go('#/invoices'); await p.asReload(); await p.go('#/invoice/new?type=sale'); await p.closeDlg();
  const n0 = await p.evaluate(() => db.invoices.length);
  await p.click('[data-act=save]'); await p.waitForTimeout(600);
  return (await p.evaluate(() => db.invoices.length)) - n0;
};
const verdict = async (p, hash) => { await p.go(hash); await p.waitForSelector('#view p.ok, #view p.bad', { timeout: 8000 }); return (await p.locator('#view p.ok, #view p.bad').first().innerText()).trim(); };

module.exports = [
  {
    name: 'فاتورة آجلة قديمة على «زبون عام»: الفتح ما بيقلبها نقدي، والحفظ ممنوع لحتى تختار الزبون — ودفعتها ما بتنمسح',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      await p.evaluate(() => {
        const wk = ensureWalkin(); const it = db.items.find(x => x.id === 'it1'); it.sellPrice = 14870; it.buyPrice = 12500;
        db.invoices.push({ id: 'w69', type: 'sale', no: 69, rep: 'محمد', date: '2026-11-29', pay: 'credit', cashAcc: '', party: wk.id, cur: 'base', rate: '', lines: [{ item: 'it1', qty: 1, price: 14870 }], discount: 0, addition: 0, created: 1 });
        db.vouchers.push({ id: 'r7', type: 'receipt', no: 7, rep: 'محمد', date: '2026-11-29', acc: wk.id, cashAcc: 'cash', amount: 21530, cur: 'base', rate: '', inv: 'w69', created: 2 });
        save();
      });
      const cash0 = await p.evaluate(() => partyBal(acc('cash')));
      await p.go('#/invoice/w69');
      const shown = await p.evaluate(() => ({ pay: document.querySelector('[name=pay]').value, payment: document.querySelector('[name=payment]').value, dirty: !document.getElementById('dirtyNote').hidden, note: !document.getElementById('wkCreditNote').hidden }));
      assert.deepStrictEqual(shown, { pay: 'credit', payment: '21530', dirty: false, note: true }, 'بتضل آجلة وما في «تغييرات ما انحفظت»، وفي تنبيه');
      await p.click('[data-act=save]'); await p.waitForTimeout(500);
      assert.match(await p.text('#toast'), /اختر الزبون الصحيح/);
      let st = await p.evaluate(() => ({ pay: db.invoices.find(x => x.id === 'w69').pay, r7: !!db.vouchers.find(v => v.id === 'r7'), cash: partyBal(acc('cash')) }));
      assert.deepStrictEqual(st, { pay: 'credit', r7: true, cash: cash0 }, 'ما تغيّر شي');
      // الإصلاح الصحيح: نختار الزبون الحقيقي ← الفاتورة والدفعة بينتقلوا عليه
      await p.evaluate(() => { leaveGuard = null; const s = document.querySelector('[name=party]'); s.value = 'c1'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      await p.click('[data-act=save]'); await p.waitForTimeout(600);
      st = await p.evaluate(() => ({ inv: (({ pay, party }) => ({ pay, party }))(db.invoices.find(x => x.id === 'w69')), r7: (({ acc: a, inv: i }) => ({ acc: a, inv: i }))(db.vouchers.find(v => v.id === 'r7')), bal: partyBal(acc('c1')), wk: partyBal(ensureWalkin()), cash: partyBal(acc('cash')) }));
      assert.deepStrictEqual(st, { inv: { pay: 'credit', party: 'c1' }, r7: { acc: 'c1', inv: 'w69' }, bal: 14870 - 21530, wk: 0, cash: cash0 });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'سند القبض ما بينحفظ بلا تاريخ (كان ينحفظ ويطلع برصيد غير على الأجهزة التانية)',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      await p.go('#/voucher/new?type=receipt&acc=c1');
      await p.fill('[name=amount]', '2000');
      await p.fill('[name=date]', '');
      await p.click('[data-act=save]'); await p.waitForTimeout(400);
      assert.strictEqual(await p.evaluate(() => db.vouchers.length), 0, 'ما انحفظ');
      assert.match(await p.text('#toast'), /أدخل تاريخ السند/);
      await p.fill('[name=date]', today());
      await p.evaluate(() => { leaveGuard = null; });
      await p.click('[data-act=save]'); await p.waitForTimeout(400);
      assert.deepStrictEqual(await p.evaluate(() => db.vouchers.map(v => [v.amount, v.date])), [[2000, today()]]);
    },
  },
  {
    name: 'السعر بالسالب مرفوض من المدير كمان (متل ما السيرفر بيرفضه من المندوب)',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      const n = await saveDraft(p, { lines: [{ item: 'it1', qty: 1, price: 1000 }, { item: 'it2', qty: 1, price: -500 }], inv: { date: today(), pay: 'credit', cashAcc: '', party: 'c1', discount: 0 } });
      assert.strictEqual(n, 0);
      assert.match(await p.text('#toast'), /بالسالب/);
      assert.strictEqual(await p.evaluate(() => partyBal(acc('c1'))), 0);
    },
  },
  {
    name: 'سقف الدين: المندوب ممنوع يتجاوزه (وما بينكشفله الرصيد)، والمدير بيطلعله تأكيد',
    fn: async b => {
      const draft = box => ({ lines: [{ item: 'it1', qty: 5, price: 1000 }], inv: { date: today(), pay: 'credit', cashAcc: box, party: 'c1', discount: 0 } });
      const r = await page(b, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await r.evaluate(() => {
        db.accounts.push({ id: 'repbox_1', code: '1113', name: 'صندوق المندوب: محمد', type: 'asset', parent: 'cashGroup', group: false, repBox: 'محمد' });
        db.accounts.push({ id: 'c1', code: '112001', name: 'زبون بسقف', type: 'asset', parent: 'customers', group: false, phone: '', limit: 1000 });
        db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 850, openQty: 500 }); ensureWalkin(); save();
      });
      assert.strictEqual(await saveDraft(r, draft('repbox_1')), 0, 'المندوب ما بيتجاوز السقف');
      const t = await r.text('#toast');
      assert.match(t, /سقف الدين/); assert.doesNotMatch(t, /\d{3}/, 'بلا ما يبيّن رصيد الزبون للمندوب');
      assert.strictEqual(await saveDraft(r, { ...draft('repbox_1'), lines: [{ item: 'it1', qty: 1, price: 1000 }] }), 1, 'ضمن السقف عادي');
      // المدير: تأكيد — رفض = ما بينحفظ، قبول = بينحفظ
      for (const [dialog, want] of [['dismiss', 0], ['accept', 1]]) {
        const m = await page(b, { cloud: OWNER, dialog });
        await m.evaluate(() => { db.accounts.push({ id: 'c1', code: '112001', name: 'زبون بسقف', type: 'asset', parent: 'customers', group: false, phone: '', limit: 1000 }); db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 850, openQty: 500 }); ensureWalkin(); save(); });
        assert.strictEqual(await saveDraft(m, draft('cash')), want, 'المدير: ' + dialog);
      }
    },
  },
  {
    name: 'حذف فاتورة إلها دفعة: بيسأل، و«إبقاء الدفعة» بيخلّيها سند قبض عادي والصندوق ما بينقص',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      const add = () => p.evaluate(() => {
        db.invoices.push({ id: 'd1', type: 'sale', no: 1, date: today(), pay: 'credit', cashAcc: '', party: 'c1', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 10, price: 1000 }], discount: 0, created: 1 });
        db.vouchers.push({ id: 'dv1', type: 'receipt', no: 1, date: today(), acc: 'c1', cashAcc: 'cash', amount: 3000, cur: 'base', rate: '', note: 'دفعة على فاتورة مبيع رقم 1', inv: 'd1', created: 2 });
        save();
      });
      await add();
      await p.go('#/invoice/d1');
      await p.click('[data-act=del]'); await p.waitForTimeout(300);
      assert.match(await p.text('#dlg'), /سند قبض رقم 1: 3,000/);
      await p.click('#delKeep'); await p.waitForTimeout(400);
      let st = await p.evaluate(() => ({ inv: db.invoices.length, v: db.vouchers.map(v => ({ inv: v.inv || '', note: v.note })), cash: partyBal(acc('cash')), cust: partyBal(acc('c1')) }));
      assert.deepStrictEqual(st, { inv: 0, v: [{ inv: '', note: 'دفعة على فاتورة مبيع رقم 1 (الفاتورة محذوفة)' }], cash: 3000, cust: -3000 });
      // «حذف الفاتورة والدفعة» متل قبل
      await p.evaluate(() => { db.vouchers = []; save(); });
      await add();
      await p.go('#/invoice/d1');
      await p.click('[data-act=del]'); await p.waitForTimeout(300);
      await p.click('#delAll'); await p.waitForTimeout(400);
      st = await p.evaluate(() => ({ inv: db.invoices.length, v: db.vouchers.length, cash: partyBal(acc('cash')) }));
      assert.deepStrictEqual(st, { inv: 0, v: 0, cash: 0 });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'دفعة الفاتورة الآجلة بتروح عالصندوق يلي بتختاره (كانت تروح دايماً لأول صندوق)',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      const st = () => p.evaluate(() => { const v = db.vouchers.find(x => x.inv); return { box: v && v.cashAcc, cash: partyBal(acc('cash')), bank: partyBal(acc('bank')), cust: partyBal(acc('c1')) }; });
      // دفعة 3000 على فاتورة آجلة 10000، مقبوضة بالبنك
      assert.strictEqual(await saveDraft(p, { payment: '3000', lines: [{ item: 'it1', qty: 10, price: 1000 }], inv: { date: today(), pay: 'credit', cashAcc: 'bank', party: 'c1', discount: 0 } }), 1);
      assert.deepStrictEqual(await st(), { box: 'bank', cash: 0, bank: 3000, cust: 7000 });
      // بفتحها: الخانة بتبيّن صندوق الدفعة، وما في «تغييرات ما انحفظت»
      const id = await p.evaluate(() => db.invoices[0].id);
      await p.go('#/invoice/' + id);
      const ui = () => p.evaluate(() => { const w = document.getElementById('cashWrap'); return { box: document.querySelector('[name=cashAcc]').value, shown: getComputedStyle(w).visibility, label: w.querySelector('span').textContent, dirty: !document.getElementById('dirtyNote').hidden }; });
      assert.deepStrictEqual(await ui(), { box: 'bank', shown: 'visible', label: 'صندوق الدفعة', dirty: false });
      // تغيير الصندوق لحاله = تعديل لازم ينحفظ
      await p.evaluate(() => { const s = document.querySelector('[name=cashAcc]'); s.value = 'cash'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      assert.strictEqual(await p.evaluate(() => leaveGuard.dirty()), true, 'الخروج بلا حفظ بينبّه');
      await p.click('[data-act=save]'); await p.waitForTimeout(600);
      assert.deepStrictEqual(await st(), { box: 'cash', cash: 3000, bank: 0, cust: 7000 });
      // حفظ بلا تغيير ما بيقلب الصندوق
      await p.go('#/invoice/' + id);
      assert.deepStrictEqual(await ui(), { box: 'cash', shown: 'visible', label: 'صندوق الدفعة', dirty: false });
      await p.click('[data-act=save]'); await p.waitForTimeout(600);
      assert.deepStrictEqual(await st(), { box: 'cash', cash: 3000, bank: 0, cust: 7000 });
      // بلا دفعة: الخانة مخفية (الفاتورة الآجلة ما إلها صندوق)
      await p.go('#/invoice/' + id);
      await p.fill('[name=payment]', '');
      assert.strictEqual(await p.evaluate(() => getComputedStyle(document.getElementById('cashWrap')).visibility), 'hidden');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'استيراد الزباين: اسم مكرر بنفس الملف بيصير زبونين (ما بيضيع رصيد الأول) مع تنبيه',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      const r = await p.evaluate(() => {
        const rows = [['الاسم', 'الهاتف', 'الرصيد'], ['أبو محمد', '0991111111', '150000'], ['أبو محمد', '0992222222', '20000'], ['محل الأمانة', '', '5000']];
        const res = ItemImport.runParties(rows, 0, { name: 0, phone: 1, bal: 2 }, 'update', { kind: 'c', flip: '0' }); save();
        return { res: { c: res.c, upd: res.upd, bal: res.bal, dup: res.dup }, list: customers().filter(a => !isWalkin(a.id)).map(a => [a.name, a.phone, partyBal(a)]) };
      });
      assert.deepStrictEqual(r.res, { c: 3, upd: 0, bal: 3, dup: 1 });
      assert.deepStrictEqual(r.list, [['أبو محمد', '0991111111', 150000], ['أبو محمد', '0992222222', 20000], ['محل الأمانة', '', 5000]]);
      // نفس الملف مرة تانية: كل اسم بيحدّث حسابه (ما بيزيد زباين) والرصيد ما بيتضاعف
      const again = await p.evaluate(() => {
        const rows = [['الاسم', 'الرمز', 'الرصيد'], ['أبو محمد', customers().find(a => a.phone === '0991111111').code, '150000']];
        ItemImport.runParties(rows, 0, { name: 0, code: 1, bal: 2 }, 'update', { kind: 'c', flip: '0' }); save();
        return customers().filter(a => !isWalkin(a.id)).reduce((s, a) => s + partyBal(a), 0);
      });
      assert.strictEqual(again, 175000);
    },
  },
  {
    name: 'مرتجع الشراء: القيد دايماً متوازن حتى لو الكلفة فيها نص قرش (والميزان متوازن)',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      const e = await p.evaluate(() => {
        db.items.push({ id: 'it9', code: '9', name: 'مادة', sellPrice: 6, buyPrice: 1, openQty: 0 });
        db.invoices.push({ id: 'p1', type: 'purchase', no: 1, date: today(), pay: 'credit', cashAcc: '', party: 's1', cur: 'base', rate: '', lines: [{ item: 'it9', qty: 1, price: 1 }, { item: 'it9', qty: 1, price: 1.01 }], discount: 0, created: 1 });
        db.invoices.push({ id: 'pr1', type: 'purchaseReturn', no: 1, date: today(), pay: 'credit', cashAcc: '', party: 's1', cur: 'base', rate: '', lines: [{ item: 'it9', qty: 1, price: 5 }], discount: 0, created: 2 });
        save();
        const x = engine().entries.find(q => q.ref === 'pr1');
        return { dr: r2(x.lines.reduce((s, l) => s + l.dr, 0)), cr: r2(x.lines.reduce((s, l) => s + l.cr, 0)) };
      });
      assert.deepStrictEqual(e, { dr: 5, cr: 5 });
      assert.strictEqual(await verdict(p, '#/report/trial'), 'الميزان متوازن ✓');
    },
  },
  {
    name: 'الترقيم: الرقم المحلي بيتعلّم حتى لو جلسة السحابة منتهية (هيك بيتصلّح إذا تكرر)',
    fn: async b => {
      const a = await page(b, { cloud: { ...OWNER } });
      const on = await a.evaluate(() => { Cloud.take = () => 0; return newNo('sale'); });
      const x = await page(b, { cloud: { ...OWNER, session: null } });
      const off = await x.evaluate(() => { Cloud.take = () => 0; return newNo('sale'); });
      const n = await page(b, { cloud: null });
      const none = await n.evaluate(() => newNo('sale'));
      assert.deepStrictEqual([on.nl, off.nl, none.nl], [1, 1, undefined], 'جهاز بلا سحابة ما في داعي يعلّم');
    },
  },
  {
    name: 'الترقيم: رقمين مكررين بلا علامة (من نسخ قديمة) — موبايل المدير بيعطي الأحدث رقم جديد وبيحفظ القديم، والمندوب ما بيلمسهن',
    fn: async b => {
      const mk = () => {
        db.invoices.push({ id: 'old27', type: 'sale', no: 27, date: today(), pay: 'credit', party: 'c1', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 1, price: 1000 }], discount: 0, created: 1 },
          { id: 'new27', type: 'sale', no: 27, date: today(), pay: 'credit', party: 'c2', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 2, price: 1000 }], discount: 0, created: 2 });
        save();
      };
      const r = await page(b, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await base(r); await r.evaluate(mk);
      await r.evaluate(() => Cloud.sync(true)); await r.waitForTimeout(300);
      assert.deepStrictEqual(await r.evaluate(() => db.invoices.map(i => i.no)), [27, 27], 'المندوب ما بيغيّر أرقام المدير');
      const p = await page(b, { cloud: OWNER });
      await base(p); await p.evaluate(mk);
      p.cloud.counter = 40;
      await p.evaluate(() => { const t = toast; window.__toasts = []; toast = (m, x) => { __toasts.push(m); t(m, x); }; });
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(300);
      const st = await p.evaluate(() => db.invoices.map(i => [i.id, i.no, i.prevNo || '']));
      assert.deepStrictEqual(st, [['old27', 27, ''], ['new27', 41, 27]]);
      assert.ok((await p.evaluate(() => __toasts)).some(m => /تم تغيير رقم مكرر: فاتورة 27 ← 41/.test(m)));
      await p.go('#/invoice/new27');
      assert.match(await p.text('h1'), /رقم 41 \(كان 27\)/);
    },
  },
  {
    name: 'حذف زبون بلا حركات = أرشفة: بيختفي من القوائم، وإذا وصله فاتورة من جهاز تاني بيرجع يبيّن مع دينه',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      await p.go('#/parties?t=c');
      await p.click('[data-act=del][data-id=c2]'); await p.waitForTimeout(300);
      let st = await p.evaluate(() => ({ stored: !!db.accounts.find(a => a.id === 'c2'), archived: !!acc('c2').archived, inList: customers().some(a => a.id === 'c2'), inPage: document.getElementById('view').textContent.includes('زبون تاني') }));
      assert.deepStrictEqual(st, { stored: true, archived: true, inList: false, inPage: false });
      // فاتورة آجلة عليه وصلت من موبايل مندوب كان بلا نت
      await p.evaluate(() => { db.invoices.push({ id: 'r1', type: 'sale', no: 1, rep: 'محمد', date: today(), pay: 'credit', cashAcc: '', party: 'c2', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 5, price: 1000 }], discount: 0, created: 1 }); save(); });
      await p.go('#/'); await p.go('#/parties?t=c');
      st = await p.evaluate(() => ({ archived: !!acc('c2').archived, inList: customers().some(a => a.id === 'c2'), bal: partyBal(acc('c2')), debts: debtors().reduce((s, d) => s + d.bal, 0) }));
      assert.deepStrictEqual(st, { archived: false, inList: true, bal: 5000, debts: 5000 });
      // «زبون عام» ما بينحذف
      await p.evaluate(() => { const w = ensureWalkin(); window.__wk = w.id; });
      await p.click(`[data-act=del][data-id=walkin]`); await p.waitForTimeout(200);
      assert.match(await p.text('#toast'), /لا يُحذف/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'فاتورة على حساب انحذف نهائياً (من نسخة قديمة على جهاز تاني): بينعمل «حساب غير معروف» بنفس الرقم — الدين ظاهر والميزان متوازن',
    fn: async b => {
      const p = await page(b, { cloud: OWNER });
      await base(p);
      await p.evaluate(() => Cloud.sync(true)); // قبل أول مزامنة ناجحة ما منعمل شي (الحسابات ممكن تكون لسا ما وصلت)
      await p.evaluate(() => { db.invoices.push({ id: 'm1', type: 'sale', no: 9, date: today(), pay: 'credit', cashAcc: '', party: 'gone1', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 5, price: 1000 }], discount: 0, created: 1 }); save(); });
      await p.evaluate(() => Cloud.sync(true));
      await p.go('#/invoices');
      // إذا كانت المزامنة شغّالة لحظة الفتح بيستنى للمرة الجاية (التنقّل الجاي) — منعيد الفتح لحتى يصير
      await p.waitForFunction(() => { if (!acc('gone1') && !Cloud.info().busy) route(); return !!acc('gone1'); }, null, { timeout: 8000, polling: 300 });
      await p.waitForTimeout(700);
      const st = await p.evaluate(() => ({ name: acc('gone1') && acc('gone1').name, bal: partyBal(acc('gone1')), debts: debtors().reduce((s, d) => s + d.bal, 0) }));
      assert.deepStrictEqual(st, { name: 'حساب غير معروف — من جهاز آخر', bal: 5000, debts: 5000 });
      assert.match(await p.text('#toast'), /حساب غير معروف/);
      assert.strictEqual(await verdict(p, '#/report/trial'), 'الميزان متوازن ✓');
      assert.strictEqual(await verdict(p, '#/report/balance'), 'الميزانية متوازنة ✓');
    },
  },
];
