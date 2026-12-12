'use strict';
// سيارة المندوب: بضاعة بالسيارة، تحميل وتنزيل، فواتير المندوب من السيارة، التنبيه والمنع، والجرد
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const BOX = { id: 'repbox_1', code: '1113', name: 'صندوق المندوب: محمد', type: 'asset', parent: 'cashGroup', group: false, repBox: 'محمد' };
const ITEMS = [{ id: 'it1', code: '1', name: 'بسكوت', sellPrice: 1000, buyPrice: 800, openQty: 100, openCost: 800 }, { id: 'it2', code: '2', name: 'شاي', sellPrice: 500, buyPrice: 400, openQty: 40, openCost: 400 }];
const setup = (p, extra = {}) => p.evaluate(([box, items, x]) => { db.accounts.push(box); db.items.push(...items); ensureWalkin(); Object.assign(db.settings, x); save(); route(); }, [BOX, ITEMS, extra]);
const loc = (p, id) => p.evaluate(i => ({ ...engine().stock[i].loc, qty: engine().stock[i].qty }), id);
const draft = qty => JSON.stringify({ lines: [{ item: 'it1', qty, price: 1000 }], payment: '', inv: { date: new Date().toISOString().slice(0, 10), pay: 'cash', cashAcc: 'repbox_1', party: 'walkin' }, at: Date.now() });

module.exports = [
  {
    name: 'المدير بيشغّل سيارة المندوب وبيحمّلها من المحل — المخزون بيتقسم (المحل / السيارة) والمجموع والحسابات ما بتتغيّر',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      const inv0 = await p.evaluate(() => natural(acc('inventory'), rollAll().inventory));
      await p.go('#/car/' + encodeURIComponent('محمد'));
      await p.click('[data-act=on]'); await p.waitForTimeout(300);
      assert.ok(await p.evaluate(() => carOn('محمد')));
      await p.click('a[href*="from=shop"]'); await p.waitForTimeout(400);
      await p.fill('#trAdd', '1 - بسكوت'); await p.dispatchEvent('#trAdd', 'change');
      await p.fill('.tr-q[data-i="0"]', '30'); await p.dispatchEvent('.tr-q[data-i="0"]', 'input');
      await p.fill('#trAdd', '2 - شاي'); await p.dispatchEvent('#trAdd', 'change');
      await p.fill('.tr-q[data-i="1"]', '10'); await p.dispatchEvent('.tr-q[data-i="1"]', 'input');
      await p.click('#trF button.pri'); await p.waitForTimeout(400);
      assert.match(p.url(), /#\/car\//);
      assert.deepStrictEqual(await loc(p, 'it1'), { shop: 70, 'car:محمد': 30, qty: 100 });
      assert.deepStrictEqual(await loc(p, 'it2'), { shop: 30, 'car:محمد': 10, qty: 40 });
      assert.match(await p.text(), /بسكوت 30 30,000/);
      assert.strictEqual(await p.evaluate(() => natural(acc('inventory'), rollAll().inventory)), inv0, 'النقل ما بيغيّر قيمة المخزون');
      assert.strictEqual(await p.evaluate(() => db.transfers.length), 1);
      // تقرير الجرد: عمود للمحل وللسيارة
      await p.go('#/report/stock');
      assert.match(await p.text(), /المحل سيارة محمد المجموع/);
      assert.match(await p.text(), /بسكوت 70 30 100/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'فواتير المندوب (بعد تشغيل السيارة) بتنقص من السيارة، وفواتير المدير والفواتير القديمة من المحل',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p, { cars: { 'محمد': { since: 5000 } } });
      const r = await p.evaluate(() => {
        const iv = (id, created, rep, qty) => ({ id, type: 'sale', no: id.length, date: '2026-12-01', created, pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'it1', qty, price: 1000 }], discount: 0, ...(rep ? { rep } : {}) });
        db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 6000, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 20 }] });
        db.invoices.push(iv('old', 1000, 'محمد', 3), iv('new', 7000, 'محمد', 4), iv('boss', 7000, '', 2));
        save(); return engine().stock.it1.loc;
      });
      assert.deepStrictEqual(r, { shop: 75, 'car:محمد': 16 });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المندوب: «بضاعتي» بتبيّن اللي معه، والفاتورة بتبيّن كمية السيارة، وإذا باع أكتر بيتنبّه (وإذا لغى ما بتنحفظ)',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' }, dialog: 'dismiss' });
      await setup(p, { cars: { 'محمد': { since: 1 } } });
      await p.evaluate(() => { db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 3 }] }); save(); route(); });
      assert.match(await p.text(), /بضاعتي/);
      await p.go('#/car');
      assert.match(await p.text(), /بضاعتي في السيارة/); assert.match(await p.text(), /بسكوت 3/);
      assert.strictEqual(await p.locator('a[href*="from=shop"]').count(), 0, 'المندوب ما بيحمّل لحاله');
      await p.go('#/transfer/new'); assert.doesNotMatch(p.url(), /transfer/, 'صفحة النقل مسكّرة عالمندوب');
      await p.evaluate(d => localStorage.setItem('daftar_draft_sale', d), draft(5));
      await p.asReload(); await p.go('#/invoice/new?type=sale'); await p.closeDlg();
      assert.match(await p.text('.ln-card'), /📦 3|3/);
      const n0 = await p.evaluate(() => db.invoices.length);
      const msgs = []; p.on('dialog', d => msgs.push(d.message()));
      await p.click('[data-act=save]'); await p.waitForTimeout(600);
      assert.ok(msgs.some(m => /أكثر مما معك في السيارة/.test(m) && /بالفاتورة 5 — بالسيارة 3/.test(m)), msgs.join('|'));
      assert.strictEqual(await p.evaluate(() => db.invoices.length), n0, 'لغى ← ما لازم تنحفظ');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المندوب: إذا المدير مختار «امنعه» ما بتنحفظ الفاتورة أبداً — وإذا الكمية بتكفي بتنحفظ عادي',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await setup(p, { cars: { 'محمد': { since: 1, block: '1' } } });
      await p.evaluate(() => { db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 3 }] }); save(); });
      await p.evaluate(d => localStorage.setItem('daftar_draft_sale', d), draft(5));
      await p.asReload(); await p.go('#/invoice/new?type=sale'); await p.closeDlg();
      const n0 = await p.evaluate(() => db.invoices.length);
      await p.click('[data-act=save]'); await p.waitForTimeout(600);
      assert.match(await p.text('#toast'), /ما معك كفاية بالسيارة/);
      assert.strictEqual(await p.evaluate(() => db.invoices.length), n0);
      assert.deepStrictEqual(p.errors, []);
      // كمية بتكفي ← بتنحفظ عادي
      const o = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await setup(o, { cars: { 'محمد': { since: 1, block: '1' } } });
      await o.evaluate(() => { db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 3 }] }); save(); });
      await o.evaluate(d => localStorage.setItem('daftar_draft_sale', d), draft(2));
      await o.asReload(); await o.go('#/invoice/new?type=sale'); await o.closeDlg();
      const m0 = await o.evaluate(() => db.invoices.length);
      await o.click('[data-act=save]'); await o.waitForTimeout(600);
      assert.strictEqual(await o.evaluate(() => db.invoices.length), m0 + 1);
      assert.strictEqual(await o.evaluate(() => engine().stock.it1.loc['car:محمد']), 1);
      assert.deepStrictEqual(o.errors, []);
    },
  },
  {
    name: 'جرد السيارة: النقص على المندوب (فاتورة على صندوقه بسعر المبيع)، الزيادة من المحل، وتنزيل الباقي للمحل',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p, { cars: { 'محمد': { since: 1 } } });
      await p.evaluate(() => { db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 10 }, { item: 'it2', qty: 5 }] }); save(); });
      await p.go('#/carcount/' + encodeURIComponent('محمد'));
      await p.click('[data-act=calc]'); await p.waitForTimeout(200);
      assert.match(await p.text('#toast'), /اكتب العدّ لكل المواد/);
      await p.fill('.cc-q[data-i="0"]', '8'); await p.dispatchEvent('.cc-q[data-i="0"]', 'input');
      await p.fill('.cc-q[data-i="1"]', '6'); await p.dispatchEvent('.cc-q[data-i="1"]', 'input');
      await p.click('[data-act=calc]'); await p.waitForTimeout(200);
      const t = await p.text('#ccRes');
      assert.match(t, /نقص .*بسكوت 2 2,000/); assert.match(t, /زيادة .*شاي 1/); assert.match(t, /على المندوب/);
      await p.check('[name=unload]');
      const box0 = await p.evaluate(() => natural(acc('repbox_1'), rollAll().repbox_1));
      await p.click('[data-act=apply]'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => ({ it1: engine().stock.it1.loc, it2: engine().stock.it2.loc, box: natural(acc('repbox_1'), rollAll().repbox_1), inv: db.invoices.find(i => i.note === 'نقص في جرد السيارة') }));
      assert.strictEqual(r.box - box0, 2000, 'النقص لازم يصير دين على صندوق المندوب');
      assert.deepStrictEqual([r.inv.rep, r.inv.lines[0].qty, r.inv.lines[0].price], ['محمد', 2, 1000]);
      assert.deepStrictEqual(r.it1, { shop: 98, 'car:محمد': 0 });
      assert.deepStrictEqual(r.it2, { shop: 40, 'car:محمد': 0 }, 'الزيادة من المحل، وبعدين الكل نزل للمحل');
      assert.match(p.url(), /#\/car\//);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'جرد السيارة: النقص كخسارة بينشال من المخزون على الكلفة (مصروف) بلا فاتورة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p, { cars: { 'محمد': { since: 1 } } });
      await p.evaluate(() => { db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 10 }] }); save(); });
      const before = await p.evaluate(() => ({ inv: natural(acc('inventory'), rollAll().inventory), cogs: natural(acc('cogs'), rollAll().cogs), n: db.invoices.length }));
      await p.go('#/carcount/' + encodeURIComponent('محمد'));
      await p.click('[data-act=fill]');
      await p.fill('.cc-q[data-i="0"]', '7'); await p.dispatchEvent('.cc-q[data-i="0"]', 'input');
      await p.click('[data-act=calc]'); await p.waitForTimeout(200);
      await p.check('[name=sh][value=loss]');
      await p.click('[data-act=apply]'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => ({ inv: natural(acc('inventory'), rollAll().inventory), cogs: natural(acc('cogs'), rollAll().cogs), n: db.invoices.length, car: engine().stock.it1.loc['car:محمد'], qty: engine().stock.it1.qty }));
      assert.strictEqual(r.n, before.n, 'ما لازم تنعمل فاتورة');
      assert.strictEqual(before.inv - r.inv, 2400); assert.strictEqual(r.cogs - before.cogs, 2400);
      assert.strictEqual(r.car, 7); assert.strictEqual(r.qty, 97);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'إيقاف السيارة ممنوع إذا لسا فيها بضاعة، وبعد الإيقاف فواتير المندوب الجديدة من المحل (والقديمة بتضل من السيارة)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p, { cars: { 'محمد': { since: 1 } } });
      await p.evaluate(() => { db.transfers.push({ id: 't1', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 2 }] }); save(); });
      await p.go('#/car/' + encodeURIComponent('محمد'));
      await p.click('[data-act=off]'); await p.waitForTimeout(200);
      assert.match(await p.text('#toast'), /لا تزال هناك بضاعة في السيارة/);
      await p.evaluate(() => { db.invoices.push({ id: 'a', type: 'sale', no: 1, date: '2026-12-01', created: 3, pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 2, price: 1000 }], discount: 0, rep: 'محمد' }); save(); route(); });
      await p.click('[data-act=off]'); await p.waitForTimeout(300);
      assert.strictEqual(await p.evaluate(() => carOn('محمد')), false);
      await p.evaluate(() => { db.invoices.push({ id: 'b', type: 'sale', no: 2, date: '2026-12-02', created: Date.now() + 10, pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 5, price: 1000 }], discount: 0, rep: 'محمد' }); save(); });
      assert.deepStrictEqual(await loc(p, 'it1'), { shop: 93, 'car:محمد': 0, qty: 93 });
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'النقل بيرتفع للسحابة وبيوصل لموبايل المندوب (ومن غير سيارات كل شي متل قبل)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await setup(p);
      assert.deepStrictEqual(await loc(p, 'it1'), { shop: 100, qty: 100 }, 'بلا سيارات: كل البضاعة بالمحل');
      await p.go('#/report/stock'); assert.doesNotMatch(await p.text(), /المحل/, 'بلا سيارات ما في أعمدة زيادة');
      await p.evaluate(() => { db.settings.cars = { 'محمد': { since: 1 } }; db.transfers.push({ id: 't9', no: 1, date: '2026-12-01', created: 2, from: 'shop', to: 'car:محمد', lines: [{ item: 'it1', qty: 4 }] }); save(); });
      // Wait for the real sync state, not an arbitrary sleep or a manual call skipped while busy.
      await p.waitForFunction(()=>!Cloud.info().busy);
      await p.evaluate(()=>Cloud.sync(true));
      await p.waitForFunction(()=>!Cloud.info().busy && Cloud.info().pending===0,null,{timeout:15000});
      assert.ok(p.cloud.pushed.some(r => r.kind === 'transfers' && r.id === 't9'), 'النقل لازم يرتفع');
      // Replay the actual manager upload, not a separately fabricated transfer.
      const last=new Map();
      for(const row of p.cloud.pushed) last.set(row.kind+'/'+row.id,row);
      const recs=[...last.values()].map(({kind,id,data,deleted})=>({kind,id,data,deleted:!!deleted}));
      assert.ok(recs.some(r=>r.kind==='items' && r.id==='it1' && !r.deleted),'uploaded item required');
      assert.ok(recs.some(r=>r.kind==='settings' && r.id==='main' && r.data?.cars?.['محمد']),'uploaded car settings required');
      // Install mock server contents before first navigation so automatic sync cannot race route replacement.
      const q=await page(base,{cloud:REP,ls:{daftar_rep_name:'محمد'},cloudOpts:{records:recs}});
      await q.waitForFunction(()=>!Cloud.info().busy);
      await q.evaluate(()=>Cloud.sync(true));
      await q.waitForFunction(()=>!Cloud.info().busy && db.transfers.some(t=>t.id==='t9') && !!engine().stock.it1,null,{timeout:15000});
      assert.strictEqual(await q.evaluate(()=>engine().stock.it1.loc['car:محمد']),4);
      assert.strictEqual(await q.evaluate(()=>engine().stock.it1.loc.shop),96);
      assert.strictEqual(await q.evaluate(()=>engine().stock.it1.qty),100);
      assert.deepStrictEqual(p.errors, []); assert.deepStrictEqual(q.errors, []);
    },
  },
];
