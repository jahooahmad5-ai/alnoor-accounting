'use strict';
// التخزين (IndexedDB والنسخ الأوتوماتيكية)، الطباعة، والآلة الحاسبة
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

// محاكاة الطابعة: منرجّع الصورة من أوامر ESC/POS
function decodeEscpos(data, bw) {
  const rows = []; let i = 0;
  while (i < data.length) {
    if (data[i] === 0x1b && data[i + 1] === 0x40) { i += 2; continue; }
    if (data[i] === 0x1b && data[i + 1] === 0x4a) { for (let k = 0; k < data[i + 2]; k++) rows.push('0'.repeat(bw)); i += 3; continue; }
    if (data[i] === 0x1d && data[i + 1] === 0x76) {
      const m = data[i + 3], w = data[i + 4] + data[i + 5] * 256, h = data[i + 6] + data[i + 7] * 256; i += 8;
      for (let r = 0; r < h; r++) { const row = data.slice(i, i + w).map(b => b.toString(16)).join(','); rows.push(row); if (m === 2) rows.push(row); i += w; }
      continue;
    }
    if (data[i] === 0x1b && data[i + 1] === 0x64) { i += 3; continue; }
    throw new Error('أمر غريب بالبايت ' + i);
  }
  return rows;
}

module.exports = [
  {
    name: 'البيانات القديمة بتنتقل لحالها لـ IndexedDB وبتتحمّل بيانات كبيرة',
    fn: async base => {
      const old = JSON.stringify({ version: 1, settings: { company: 'محلات الاختبار' }, accounts: [], items: [{ id: 'o1', name: 'مادة قديمة' }], groups: [], invoices: [], vouchers: [], entries: [], seq: {} });
      const p = await page(base, { cloud: OWNER, ls: { 'daftar-db-v1': old } });
      assert.deepStrictEqual(await p.evaluate(() => ({ c: db.settings.company, n: db.items.length, ls: !!localStorage.getItem('daftar-db-v1'), idb: Store.info().idb })), { c: 'محلات الاختبار', n: 1, ls: false, idb: true });
      await p.evaluate(async () => { const pad = 'x'.repeat(1000); for (let i = 0; i < 8000; i++) db.items.push({ id: 'b' + i, name: 'm' + i, pad }); save(); await Store.flush(); });
      await p.reload(); await p.waitForFunction(() => typeof db !== 'undefined' && db.items.length > 1, null, { timeout: 20000 });
      assert.strictEqual(await p.evaluate(() => db.items.length), 8001, 'البيانات الكبيرة (أكبر من localStorage) لازم تضل');
    },
  },
  {
    name: 'R8.2: automatic backups retain seven days; linked restore cannot change local or remote ledger',
    fn: async base => {
      const p=await page(base,{cloud:OWNER});
      try{
        await p.waitForFunction(()=>booted&&!Cloud.info().busy);
        await p.evaluate(async()=>{
          await autoBackup();
          for(let i=1;i<=10;i++){const d=new Date(Date.now()-i*864e5);
            await Store.put('bak:'+isoLocal(d),JSON.stringify({at:d.getTime(),company:backupCompany(),db:{...db,items:Array.from({length:i},(_,k)=>({id:'o'+k,name:'old'}))}}));}
          await autoBackup();
          db.items.push({id:'new1',name:'new'});if(!(await save())||!(await Store.flush()))throw Error('fixture save');
        });
        await p.evaluate(()=>Cloud.sync(true));
        await p.waitForFunction(()=>!Cloud.info().busy&&Cloud.info().pending===0);
        await p.go('#/settings');
        await p.waitForFunction(()=>document.querySelectorAll('#autoBk .bk-row').length===7);
        const snapshot=()=>p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        const before=await snapshot();
        p.cloud.pushed.length=0;
        await p.locator('#autoBk [data-bk=back]').nth(3).click();
        await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('موقوفان مؤقتاً'));
        assert.deepStrictEqual(await snapshot(),before);
        assert.strictEqual(p.cloud.pushed.length,0);
        assert.strictEqual(await p.locator('#autoBk [data-bk=dl]').count(),7);
        assert.deepStrictEqual(p.errors,[]);
      }finally{await p.context().close();}
    },
  },
  {
    name: 'R8.2: local-only automatic snapshot restore and undo preserve data without cloud writes',
    fn:async base=>{
      const p=await page(base,{cloud:{url:'https://local-only.invalid',dirty:{}},device:{serviceWorkers:'block'}});
      try{
        await p.waitForFunction(()=>booted&&Store.info().idb&&!Cloud.info().configured&&!Cloud.info().company&&!needLogin());
        const day=await p.evaluate(async()=>{
          const d=new Date(Date.now()-3*864e5),day=isoLocal(d);
          await Store.put('bak:'+day,JSON.stringify({at:d.getTime(),company:null,db:{...db,items:[{id:'old1',name:'old'}]}}));
          db.items=[{id:'new1',name:'new'}];if(!(await save())||!(await Store.flush()))throw Error('fixture save');
          return day;
        });
        await p.go('#/settings');
        await p.locator('#autoBk [data-bk=back][data-k="bak:'+day+'"]').click();
        await p.waitForFunction(()=>db.items.length===1&&db.items[0].id==='old1'&&!window.__savingDocument&&location.hash==='#/');
        assert.strictEqual(await p.evaluate(async()=>JSON.stringify(db)===await Store.get('daftar-db-v1')),true);
        await p.go('#/settings');
        await p.locator('#autoBk [data-bk=back][data-k="bak:pre"]').click();
        await p.waitForFunction(()=>db.items.length===1&&db.items[0].id==='new1'&&!window.__savingDocument&&location.hash==='#/');
        assert.strictEqual(await p.evaluate(async()=>JSON.stringify(db)===await Store.get('daftar-db-v1')),true);
        assert.strictEqual(p.cloud.pushed.length,0);
        assert.deepStrictEqual(p.errors,[]);
      }finally{await p.context().close();}
    },
  },
  {
    name: 'الطباعة: أوامر الطابعة بترجّع نفس الإيصال (عادي وسريع) والسريع أصغر',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      const r = await p.evaluate(() => {
        db.settings.company = 'محلات النور';
        db.accounts.push({ id: 'cust1', code: '112001', name: 'أحمد', type: 'asset', parent: 'customers', group: false });
        for (let i = 0; i < 6; i++) db.items.push({ id: 'i' + i, name: 'مادة ' + i, sellPrice: 1000 });
        const inv = { id: 'x', type: 'sale', no: 5, date: today(), pay: 'credit', party: 'cust1', cur: 'base', rate: '', lines: db.items.map(it => ({ item: it.id, qty: 2, price: 1000 })), discount: 0, created: Date.now() };
        const c = Receipt.build(inv), W = c.width, H = c.height, px = c.getContext('2d').getImageData(0, 0, W, H).data, bw = W / 8;
        const want = [];
        for (let y = 0; y < H; y++) { const row = new Array(bw).fill(0); for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (px[i + 3] > 0 && px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < 150) row[x >> 3] |= 0x80 >> (x & 7); } want.push(row); }
        return { bw, H, want, slow: Array.from(Receipt.escpos(c, false)), fast: Array.from(Receipt.escpos(c, true)) };
      });
      const hex = row => row.map(b => b.toString(16)).join(',');
      const slow = decodeEscpos(r.slow, r.bw);
      assert.deepStrictEqual(slow.map(x => (/^0+$/.test(x) ? new Array(r.bw).fill(0).map(b => b.toString(16)).join(',') : x)), r.want.map(hex));
      const merged = []; for (let y = 0; y < r.H; y += 2) { const a = r.want[y], b = r.want[y + 1] || a.map(() => 0); const m = hex(a.map((v, k) => v | b[k])); merged.push(m, m); }
      const fast = decodeEscpos(r.fast, r.bw).map(x => (/^0+$/.test(x) ? new Array(r.bw).fill(0).map(b => b.toString(16)).join(',') : x));
      assert.deepStrictEqual(fast, merged);
      assert.ok(r.fast.length < r.slow.length * 0.6, `السريع لازم يكون أصغر بكتير (${r.fast.length} مقابل ${r.slow.length})`);
    },
  },
  {
    name: 'إيصال سند القبض بينرسم بالجديد والقديم',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      const h = await p.evaluate(() => {
        db.accounts.push({ id: 'cust1', code: '112001', name: 'أحمد', type: 'asset', parent: 'customers', group: false });
        return Receipt.buildVoucher({ id: 'v', type: 'receipt', no: 7, date: today(), acc: 'cust1', cashAcc: 'cash', amount: 15000, cur: 'base', rate: '', rep: 'محمد', created: Date.now() }).height;
      });
      assert.ok(h > 400);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'الآلة الحاسبة: بتحسب وبتحط النتيجة بالخانة (حتى فوق النوافذ)',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' } });
      await p.evaluate(() => { db.accounts.push({ id: 'repbox_1', code: '1113', name: 'صندوق المندوب: محمد', type: 'asset', parent: 'cashGroup', group: false, repBox: 'محمد' }); save(); route(); });
      await p.click('#calcFab');
      for (const k of ['2', '0', '0', '+', '1', '0', '%']) await p.click(`#calcBox [data-k="${k}"]`);
      assert.strictEqual(await p.textContent('#calcOut'), '220');
      await p.click('#calcBox [data-k="close"]');
      await p.click('a[href="#/vouchers?new=receipt"]'); await p.waitForTimeout(300);
      assert.ok(await p.evaluate(() => !!document.querySelector('dialog[open] #calcFab')));
      await p.click('#dlg [name=amount]'); await p.click('#calcFab');
      for (const k of ['2', '5', '0', '×', '4', '=']) await p.click(`#calcBox [data-k="${k}"]`);
      await p.click('#calcPut');
      assert.strictEqual(await p.inputValue('#dlg [name=amount]'), '1000');
    },
  },
];
