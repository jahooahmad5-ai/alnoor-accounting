'use strict';
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

module.exports = [
  {
    name: 'hardening: stable reference and original number survive duplicate resolution',
    fn: async base => {
      const p = await page(base, {cloud:OWNER});
      const result = await p.evaluate(async () => {
        const id = uid();
        const d = {id,type:'receipt',no:99,nl:1,date:today(),acc:'cash',cashAcc:'cash',amount:6,created:2,cur:'base'};
        db.vouchers.push({id:'hardnumber_server',type:'receipt',no:99,date:today(),acc:'cash',cashAcc:'cash',amount:5,created:1,cur:'base'},d);
        await save();
        await Cloud.sync(true);
        const v = db.vouchers.find(x=>x.id===id);
        return {id,ref:documentRef(v),number:v.no,old:documentNumberHistory(v),amount:v.amount,printed:voucherHtml(v).includes(id),whatsapp:waVoucherText(v).includes(id)};
      });
      assert.match(result.id,/^[0-9a-f]{32}$/);
      assert.strictEqual(result.ref,result.id);
      assert.notStrictEqual(result.number,99);
      assert.deepStrictEqual(result.old,[99]);
      assert.strictEqual(result.amount,6);
      assert.ok(result.printed && result.whatsapp);
      await p.context().close();
    },
  },
  {
    name: 'hardening: CSV formula-looking text is neutralized; numeric balances stay numeric',
    fn: async base => {
      const p = await page(base, {cloud:OWNER});
      const r = await p.evaluate(() => {
        const rows=[{name:'=1+1',balance:-5},{name:'  @SUM(1)',balance:7},{name:'أحمد',balance:0}];
        const before=JSON.stringify(rows),csv=toCsv(rows);
        return {csv,unchanged:JSON.stringify(rows)===before};
      });
      assert.ok(r.csv.includes("'=1+1,-5"));
      assert.ok(r.csv.includes("'  @SUM(1),7"));
      assert.ok(r.csv.includes('أحمد,0'));
      assert.ok(r.unchanged);
      await p.context().close();
    },
  },

  {
    name: 'hardening: unreadable legacy data blocks startup without overwriting existing copies',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(async () => {
        db.settings.company = 'بيانات موجودة';
        await save();
        localStorage.setItem('daftar-db-v1', '{broken-json');
      });
      await p.reload();
      await p.getByText('تعذّر قراءة بيانات المحاسبة', {exact:false}).waitFor();
      const result = await p.evaluate(async () => {
        const saved = await new Promise((resolve, reject) => {
          const req = indexedDB.open('daftar', 1);
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const q = req.result.transaction('kv').objectStore('kv').get('daftar-db-v1');
            q.onsuccess = () => { resolve(JSON.parse(q.result)); req.result.close(); };
            q.onerror = () => reject(q.error);
          };
        });
        return { legacy:localStorage.getItem('daftar-db-v1'), company:saved.settings.company, started:!!window.Cloud };
      });
      assert.deepStrictEqual(result, {legacy:'{broken-json',company:'بيانات موجودة',started:false});
      await p.context().close();
    },
  },
  {
    name: 'hardening: failed voucher save retries the same document without duplicate',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.context().setOffline(true);
      await p.evaluate(async () => {
        db.accounts.push({id:'hardcust',code:'112987',name:'زبون اختبار',type:'asset',parent:'customers',group:false});
        await save();
      });
      await p.go('#/voucher/new?type=receipt&mode=cust&acc=hardcust');
      await p.fill('[name=amount]', '125');
      await p.evaluate(() => { window.__originalWrite = Store.write; Store.write = () => Promise.resolve(false); });
      await p.click('[data-act=save]');
      await p.locator('dialog[open] [data-retry]').waitFor();
      assert.match(p.url(), /voucher\/new/);
      assert.strictEqual(await p.evaluate(() => db.vouchers.filter(v => v.acc === 'hardcust').length), 1);
      const id = await p.evaluate(() => db.vouchers.find(v => v.acc === 'hardcust').id);
      await p.evaluate(() => { Store.write = window.__originalWrite; });
      await p.click('dialog[open] [data-retry]');
      await p.waitForFunction(id => location.hash.includes('/voucher/' + id), id);
      const rows = await p.evaluate(async () => JSON.parse(await Store.get('daftar-db-v1')).vouchers.filter(v => v.acc === 'hardcust'));
      assert.strictEqual(rows.length, 1);
      assert.strictEqual(rows[0].id, id);
      assert.strictEqual(rows[0].amount, 125);
      assert.deepStrictEqual(p.errors, []);
      await p.context().close();
    },
  },
  {
    name: 'hardening: failed pre-restore snapshot does not report success',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      const result = await p.evaluate(async () => {
        const old = Store.put, before = JSON.stringify(db);
        Store.put = () => Promise.reject(new Error('simulated disk failure'));
        try { return { ok: await snapshotPre(), same: before === JSON.stringify(db) }; }
        finally { Store.put = old; }
      });
      assert.deepStrictEqual(result, {ok:false,same:true});
      await p.context().close();
    },
  },
  {
    name: 'hardening: more than fifty rejected edits survive and retry when endpoint returns',
    fn: async base => {
      const ids = Array.from({length:55}, (_,i) => 'hardreject'+i);
      const p = await page(base, {cloud:REP,ls:{daftar_rep_name:'محمد'},cloudOpts:{denyIds:ids,noRejects:true}});
      await p.evaluate(async ids => {
        for(const [i,id] of ids.entries()) db.invoices.push({id,type:'sale',no:i+1,date:today(),created:100+i,pay:'credit',party:'',cur:'base',rate:'',rep:'محمد',discount:0,addition:0,lines:[{item:'it1',qty:1,price:100}]});
        await save();
      }, ids);
      await p.waitForFunction(() => !Cloud.info().busy);
      await p.evaluate(() => Cloud.sync(true));
      await p.waitForFunction(() => !Cloud.info().busy);
      const queue = await p.evaluate(() => JSON.parse(localStorage.getItem('daftar-cloud-v1')).rejQ || []);
      assert.strictEqual(queue.length,55);
      assert.ok(queue.every(x => x.company==='c1'));
      const delivered = [];
      await p.unroute(/supabase\.co/);
      await p.route(/supabase\.co/, route => {
        const req = route.request();
        if (req.url().includes('/rest/v1/rejected_edits') && req.method()==='POST') {
          delivered.push(...JSON.parse(req.postData()));
          return route.fulfill({status:201,contentType:'application/json',body:''});
        }
        return p.cloud.handler(route);
      });
      for(let i=0;i<4;i++) {
        await p.waitForFunction(() => !Cloud.info().busy);
        await p.evaluate(() => Cloud.sync(true));
      }
      assert.deepStrictEqual([...new Set(delivered.map(x=>x.rec_id))].sort(), ids.slice().sort());
      assert.strictEqual(await p.evaluate(() => (JSON.parse(localStorage.getItem('daftar-cloud-v1')).rejQ || []).length),0);
      assert.deepStrictEqual(p.errors,[]);
      await p.context().close();
    },
  },
  {
    name: 'hardening: legacy documents and accounting balances survive storage/reload unchanged',
    fn: async base => {
      const p = await page(base, {cloud:OWNER});
      await p.context().setOffline(true);
      const before = await p.evaluate(async () => {
        db.accounts.push({id:'legacycust',code:'112998',name:'زبون قديم',type:'asset',parent:'customers',group:false});
        db.items.push({id:'legacyitem',name:'مادة قديمة',sellPrice:15,buyPrice:10,openQty:10,openCost:10,buyOk:1});
        db.invoices.push({id:'legacysale',type:'sale',no:17,date:today(),created:1,pay:'credit',party:'legacycust',cashAcc:'',cur:'base',rate:'',discount:0,addition:0,lines:[{item:'legacyitem',qty:2,price:15}]});
        db.vouchers.push({id:'legacyreceipt',type:'receipt',no:3,date:today(),created:2,acc:'legacycust',cashAcc:'cash',amount:5,cur:'base',rate:''});
        await save();
        const e=engine();
        return { invoices:db.invoices,vouchers:db.vouchers,stock:e.stock.legacyitem,entries:e.entries,customer:partyBal(acc('legacycust')) };
      });
      await p.reload();
      await p.waitForFunction(() => !!window.Cloud && typeof db!=='undefined' && db.invoices.some(x=>x.id==='legacysale'));
      const after = await p.evaluate(() => {
        const e=engine();
        return {invoices:db.invoices,vouchers:db.vouchers,stock:e.stock.legacyitem,entries:e.entries,customer:partyBal(acc('legacycust'))};
      });
      assert.deepStrictEqual(after,before);
      assert.strictEqual(after.customer,25);
      assert.strictEqual(after.stock.qty,8);
      await p.context().close();
    },
  },
];
