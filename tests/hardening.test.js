'use strict';
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

module.exports = [
  {
    name: 'hardening: period archive preserves live data, excludes future moves and cannot be restored as database',
    fn: async base=>{
      const p=await page(base,{cloud:OWNER});await p.context().setOffline(true);
      const result=await p.evaluate(async()=>{
        const cutoff='2026-03-01';db.settings.startDate='2026-01-01';
        db.items.push({id:'arch_item',name:'مادة',openQty:10,openCost:10,buyPrice:10});
        const mk=(id,date,qty)=>({id,type:'sale',no:1,date,created:1,pay:'cash',cashAcc:'cash',cur:'base',discount:0,addition:0,lines:[{item:'arch_item',qty,price:20}]});
        db.invoices.push(mk('arch_before',cutoff,2),mk('arch_after','2026-03-02',3));await save();
        const raw=JSON.stringify(db),live=engine(),archive=periodLedgerSnapshot(cutoff);
        const archived=JSON.stringify(archive),originalUnchanged=raw===JSON.stringify(db)&&engine()===live;
        db.items.find(x=>x.id==='arch_item').buyPrice=999;_eng=null;
        return {liveQty:live.stock.arch_item.qty,archiveQty:archive.stock.arch_item.qty,
          archiveInvoices:archive.counts.invoices,afterExcluded:!archive.entries.some(e=>e.ref==='arch_after'),
          originalUnchanged,archiveStable:archived===JSON.stringify(archive),
          issues:archive.issues.length,restorable:validBackup(archive)};
      });
      assert.deepStrictEqual(result,{liveQty:5,archiveQty:8,archiveInvoices:1,afterExcluded:true,originalUnchanged:true,archiveStable:true,issues:0,restorable:false});
      await p.context().close();
    },
  },

  {
    name: 'hardening: linked purchase return uses carrying cost, respects stock and leaves old entries unchanged',
    fn: async base=>{
      const p=await page(base,{cloud:OWNER});await p.context().setOffline(true);
      const result=await p.evaluate(async()=>{
        const item='purchase_return_item';
        db.items.push({id:item,name:'مادة',openQty:10,openCost:10});
        const mk=(id,type,date,qty,price,extra={})=>({id,type,no:1,date,created:1,party:'cash',cashAcc:'cash',pay:'cash',cur:'base',rate:'',discount:0,addition:0,lines:[{item,qty,price}],...extra});
        const source=mk('pr_source','purchase','2026-03-01',10,30);
        db.invoices.push(source);await save();
        const old=JSON.stringify(engine().entries);
        const ret=mk('pr_return','purchaseReturn','2026-03-02',4,30,{returnOf:source.id});
        ret.costPosting=createLinkedReturnPosting(ret);
        db.invoices.push(ret);await save();
        let excess=false,missingStock=false;
        try{createLinkedReturnPosting(mk('pr_over','purchaseReturn','2026-03-03',7,30,{returnOf:source.id}));}catch(e){excess=true;}
        db.invoices.push(mk('pr_sale','sale','2026-03-03',15,40));await save();
        try{createLinkedReturnPosting(mk('pr_empty','purchaseReturn','2026-03-04',2,30,{returnOf:source.id}));}catch(e){missingStock=true;}
        const E=engine(),m=E.moves.find(x=>x.ref===ret.id),j=E.entries.find(x=>x.ref===ret.id);
        return {cost:m.cost,credit:j.lines.find(l=>l.acc==='inventory').cr,balanced:j.lines.reduce((a,l)=>a+l.dr-l.cr,0),
          oldUnchanged:old===JSON.stringify(E.entries.filter(e=>e.ref===source.id||e.id==='open-stock')),excess,missingStock};
      });
      assert.deepStrictEqual(result,{cost:80,credit:80,balanced:0,oldUnchanged:true,excess:true,missingStock:true});
      await p.context().close();
    },
  },

  {
    name: 'hardening: restricted sales sync preserves stock quantities and removes financial-only cache',
    fn: async base=>{
      const p=await page(base,{cloud:REP,ls:{daftar_rep_name:'محمد'}});
      await p.evaluate(async()=>{
        db.items.push({id:'privitem',name:'مادة',sellPrice:100,buyPrice:50,openQty:20,openCost:40});
        db.entries.push({id:'privjournal',no:1,date:today(),lines:[]});
        await save();
        await Cloud.sync(true);
      });
      const d=(kind,id,data)=>({kind,id,data:{id,...data},deleted:false,updated_at:'2026-03-01T10:00:00Z'});
      const rows=[
        d('accounts','customers',{name:'العملاء',code:'112',type:'asset',group:true,parent:'curAssets'}),
        d('accounts','pcust',{name:'زبون',code:'112001',type:'asset',parent:'customers'}),
        d('accounts','pbox',{name:'صندوق محمد',code:'1113',type:'asset',parent:'cashGroup',repBox:'محمد'}),
        d('items','privitem',{name:'مادة',sellPrice:100,openQty:20}),
        d('invoices','maskedbuy',{type:'purchase',no:0,date:'2026-03-01',created:1,party:'',cashAcc:'',pay:'cash',cur:'base',stockOnly:true,lines:[{item:'privitem',qty:10,price:0}]}),
        d('invoices','ownsale',{type:'sale',no:1,date:'2026-03-02',created:2,rep:'محمد',party:'pcust',pay:'credit',cur:'base',lines:[{item:'privitem',qty:2,price:100}]}),
      ];
      let revision='rev1';
      await p.unroute(/supabase\.co/);
      await p.route(/supabase\.co/,r=>{
        const url=r.request().url();
        if(url.includes('/rpc/sales_privacy_mode'))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:true,name:'محمد',revision})});
        if(url.includes('/rpc/sales_private_page'))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(rows)});
        return p.cloud.handler(r);
      });
      await p.waitForFunction(()=>!Cloud.info().busy);
      await p.evaluate(()=>Cloud.sync(true));
      await p.waitForFunction(()=>!Cloud.info().busy&&db.__salesProjection==='c1');
      const result=await p.evaluate(async()=>{
        const disk=JSON.parse(await Store.get('daftar-db-v1'));
        return {qty:engine().stock.privitem.qty,buyCost:db.items[0].buyPrice??null,ownPrice:db.invoices.find(x=>x.id==='ownsale').lines[0].price,
          maskedPrice:db.invoices.find(x=>x.stockOnly).lines[0].price,journal:db.entries.length,scope:disk.__salesProjection,backupAllowed:validBackup(disk)};
      });
      assert.deepStrictEqual(result,{qty:28,buyCost:null,ownPrice:100,maskedPrice:0,journal:0,scope:'c1',backupAllowed:false});
      assert.equal(await p.locator('#repRemovalBar').count(),0);
      // A synchronized own sale disappears, as after a manager restore.
      rows.splice(rows.findIndex(r=>r.id==='ownsale'),1); revision='rev2';
      await p.evaluate(()=>Cloud.sync(true));
      await p.waitForFunction(()=>!Cloud.info().busy&&!db.invoices.some(d=>d.id==='ownsale')&&!!document.getElementById('repRemovalBar'));
      assert.match(await p.locator('#repRemovalBar').innerText(),/راجع المدير/);
      assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('daftar-cloud-v1')).repRemovalNotice),{company:'c1',user:'u-rep',keys:['invoices/ownsale']});
      await p.reload();
      await p.waitForFunction(()=>!!document.getElementById('repRemovalBar')&&window.Cloud&&!Cloud.info().busy);
      await p.locator('#repRemovalBar button').click();
      assert.equal(await p.locator('#repRemovalBar').count(),0);
      assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('daftar-cloud-v1')).repRemovalNotice),null);
      assert.deepStrictEqual(p.errors,[]);
      await p.context().close();
    },
  },

  {
    name: 'hardening: new frozen sale costs and linked returns preserve legacy postings and limit quantities',
    fn: async base => {
      const p=await page(base,{cloud:OWNER});
      await p.context().setOffline(true);
      const result=await p.evaluate(async()=>{
        const line=(qty,price)=>({item:'posting_item',qty,price});
        const d=(id,type,day,lines,extra={})=>({id,type,no:1,date:day,created:1,party:'posting_customer',pay:'credit',cashAcc:'',cur:'base',rate:'',discount:0,addition:0,lines,...extra});
        db.accounts.push({id:'posting_customer',name:'زبون',code:'112987',type:'asset',parent:'customers',group:false});
        db.items.push({id:'posting_item',name:'مادة',sellPrice:20,buyPrice:10,openQty:10,openCost:10});
        const old=d('posting_old','sale','2026-03-01',[line(1,20)]);
        db.invoices.push(old);await save();
        const historical=JSON.stringify(engine().entries.find(e=>e.ref===old.id));
        const sale=d('posting_sale','sale','2026-03-02',[line(2,20)]);
        sale.costPosting=createSaleCostPosting(sale);db.invoices.push(sale);
        const purchase=d('posting_purchase','purchase','2026-03-03',[line(7,30)],{party:'suppliers'});
        db.invoices.push(purchase);await save();
        const ret=d('posting_return','saleReturn','2026-03-04',[line(1,20)],{returnOf:sale.id});
        ret.costPosting=createLinkedReturnPosting(ret);db.invoices.push(ret);await save();
        let excess=false;
        try{createLinkedReturnPosting(d('posting_over','saleReturn','2026-03-05',[line(2,20)],{returnOf:sale.id}));}catch(e){excess=true;}
        const E=engine(),m=id=>E.moves.find(x=>x.ref===id);
        return {historicalUnchanged:historical===JSON.stringify(E.entries.find(e=>e.ref===old.id)),
          sale:m(sale.id).cost,returned:m(ret.id).cost,stockQty:E.stock.posting_item.qty,stockAvg:E.stock.posting_item.avg,
          excess,legacyHasPosting:!!old.costPosting,balanced:E.entries.every(e=>Math.abs(e.lines.reduce((a,l)=>a+l.dr-l.cr,0))<0.001)};
      });
      assert.deepStrictEqual({...result,stockAvg:Math.round(result.stockAvg*100)/100},
        {historicalUnchanged:true,sale:20,returned:10,stockQty:15,stockAvg:19.33,excess:true,legacyHasPosting:false,balanced:true});
      await p.context().close();
    },
  },
  {
    name: 'hardening: linked FX receipt and payment recognize gains and losses and clear original carrying value',
    fn: async base=>{
      const p=await page(base,{cloud:OWNER});
      await p.context().setOffline(true);
      const result=await p.evaluate(async()=>{
        db.accounts.push({id:'fx_customer',name:'زبون',code:'112986',type:'asset',parent:'customers',group:false},
          {id:'fx_supplier',name:'مورد',code:'21986',type:'liability',parent:'suppliers',group:false});
        db.items.push({id:'fx_item',name:'مادة',openQty:20,openCost:10});
        const d=(id,type,party)=>({id,type,no:1,date:'2026-03-01',created:1,party,pay:'credit',cur:'fx',rate:10,lines:[{item:'fx_item',qty:1,price:100}],discount:0,addition:0});
        const sale=d('fx_sale','sale','fx_customer'),buy=d('fx_buy','purchase','fx_supplier');
        db.invoices.push(sale,buy);await save();
        const before=JSON.stringify(engine().entries);
        const v=(id,type,acc,amount)=>({id,type,no:1,date:'2026-03-02',created:2,acc,cashAcc:'cash',cur:'fx',rate:12,amount});
        ensureFxAccounts();
        const r=v('fx_receipt','receipt',sale.party,40);r.fxSettlement=makeFxSettlement(r,sale.id);db.vouchers.push(r);
        const r2v=v('fx_receipt2','receipt',sale.party,60);r2v.fxSettlement=makeFxSettlement(r2v,sale.id);db.vouchers.push(r2v);
        const pay=v('fx_payment','payment',buy.party,100);pay.fxSettlement=makeFxSettlement(pay,buy.id);db.vouchers.push(pay);
        await save();
        const E=engine(),s=sums();let excess=false;
        try{makeFxSettlement(v('fx_over','receipt',sale.party,1),sale.id);}catch(e){excess=true;}
        return {originalUnchanged:before===JSON.stringify(E.entries.filter(e=>e.src!=='voucher')),
          customer:partyBal(acc(sale.party)),supplier:partyBal(acc(buy.party)),
          paid:paidBase(sale),gain:s.fxGain.cr,loss:s.fxLoss.dr,excess,
          balanced:E.entries.every(e=>Math.abs(e.lines.reduce((a,l)=>a+l.dr-l.cr,0))<0.001)};
      });
      assert.deepStrictEqual(result,{originalUnchanged:true,customer:0,supplier:0,paid:1000,gain:200,loss:200,excess:true,balanced:true});
      await p.context().close();
    },
  },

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
      assert.strictEqual(await p.evaluate(()=>db.invoices.filter(i=>i.id.startsWith('hardreject')).length),55);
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
      assert.strictEqual(delivered.length,55,'each proposal notified only once');
      assert.strictEqual(await p.evaluate(()=>db.invoices.filter(i=>i.id.startsWith('hardreject')).length),55);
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
