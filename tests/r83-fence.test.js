'use strict';
// R8.3 — بيانات وهمية وسحابة وهمية. حاجز الخادم نفسه مفحوص في tests/sql/restore-fence.test.sql
const assert = require('node:assert/strict');
const { page, OWNER } = require('./helpers');

module.exports = [
  {
    name: 'R8.3 P3: بعد تسجيل خروج من شركة لا يُستبدل دفترها المحلي',
    fn: async base => {
      const p = await page(base, { cloud: { ...OWNER, session: null, company: null, owner: false, dataCompany: 'c1' }, hash: '#/' });
      try {
        const r = await p.evaluate(async () => { const before = JSON.stringify(db); const ok = await replaceLedgerSafely(seed()); return { ok, same: before === JSON.stringify(db) }; });
        assert.deepEqual(r, { ok: false, same: true });
      } finally { await p.context().close(); }
    }
  },
  {
    name: 'R8.3 P4: لا نسخة تلقائية فارغة، والفارغة القديمة تتجدد عند وصول البيانات',
    fn: async base => {
      const p = await page(base, { cloud: null, device: { serviceWorkers: 'block' } });
      try {
        await p.waitForFunction(() => Store.info().idb);
        const r = await p.evaluate(async () => {
          const k = 'bak:' + today(); await Store.del(k);
          await autoBackup(); const empty = await Store.get(k);
          await Store.put(k, JSON.stringify({ at: 1, db: seed() }));
          db.items.push({ id: 'qa', name: 'وهمي' });
          await autoBackup(); return { empty: !!empty, items: JSON.parse(await Store.get(k)).db.items.length };
        });
        assert.deepEqual(r, { empty: false, items: 1 });
      } finally { await p.context().close(); }
    }
  },
  {
    name: 'R8.3 P1: تغيّر جيل الاستعادة يعزل المعلّق ولا يرفعه',
    fn: async base => {
      const p = await page(base, { cloud: { ...OWNER, fullPush1: 1, gen: 0, genCompany: 'c1' } });
      try {
        await p.route(/rpc\/restore_generation/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '1' }));
        await p.waitForFunction(() => !Cloud.info().busy);
        const r = await p.evaluate(async () => {
          db.invoices.push({ id: 'qa-stale', type: 'sale', no: 1, pay: 'cash', cashAcc: 'cash', date: today(), lines: [] }); save();
          for (let i = 0; i < 20 && (Cloud.info().pending || Cloud.info().busy); i++) { await Cloud.sync(true); await new Promise(s => setTimeout(s, 200)); }
          const q = JSON.parse(localStorage.getItem('daftar_restore_quarantine') || '[]');
          return { pending: Cloud.info().pending, local: db.invoices.some(i => i.id === 'qa-stale'), archived: q.flatMap(x => x.docs).some(d => d.key === 'invoices/qa-stale'), bar: !!document.getElementById('quarantineBar') };
        });
        assert.deepEqual(r, { pending: 0, local: false, archived: true, bar: true });
        assert.equal(p.cloud.pushed.some(x => x.id === 'qa-stale'), false);
      } finally { await p.context().close(); }
    }
  }
];
