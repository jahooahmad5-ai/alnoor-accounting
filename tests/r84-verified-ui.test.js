'use strict';
const assert=require('node:assert/strict');
const {page,OWNER}=require('./helpers');

module.exports=[
  {
    name:'R8.4: verified snapshot UI lists and captures on server, linked file restore is blocked',
    fn:async base=>{
      const p=await page(base,{cloud:{...OWNER,gen:0,genCompany:'c1'},device:{serviceWorkers:'block'}});
      const requests=[]; let snapshots=[];
      try {
        await p.route(/rpc\/restore_generation/,r=>r.fulfill({status:200,contentType:'application/json',body:'0'}));
        await p.route(/rpc\/(list_verified_restore_snapshots|capture_verified_restore_snapshot|emergency_restore)/,r=>{
          const name=r.request().url().split('/').pop(); requests.push({name,body:JSON.parse(r.request().postData()||'{}')});
          if(name==='capture_verified_restore_snapshot'){snapshots=[{id:7,generation:0,record_count:8,created_at:'2026-01-01T10:00:00Z'}];}
          return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(name==='capture_verified_restore_snapshot'?7:snapshots)});
        });
        await p.waitForFunction(()=>booted&&Store.info().idb&&!Cloud.info().busy);
        const blocked=await p.evaluate(async()=>{const before=JSON.stringify(db);const ok=await restoreLedger(seed(),'c1');return !ok&&before===JSON.stringify(db);});
        assert.equal(blocked,true);
        await p.go('#/settings');
        await p.locator('#cloudBk [data-cb=verified-capture]').click();
        await p.waitForFunction(()=>!!document.querySelector('#cloudBk [data-cb=verified-restore][data-id="7"]'));
        assert.deepEqual(requests.find(x=>x.name==='capture_verified_restore_snapshot').body,{p_company:'c1'});
        assert.equal(requests.some(x=>x.name==='emergency_restore'),false);
      }finally{await p.context().close();}
    }
  },
  {
    name:'R8.4: failed restore response preserves UUID and retry sends only verified snapshot ID',
    fn:async base=>{
      const p=await page(base,{cloud:{...OWNER,gen:0,genCompany:'c1'},device:{serviceWorkers:'block'}});
      const calls=[];let g=0;
      try{
        await p.route(/rpc\/restore_generation/,r=>r.fulfill({status:200,contentType:'application/json',body:String(g)}));
        await p.route(/rpc\/restore_verified_snapshot/,r=>{
          calls.push(JSON.parse(r.request().postData()));
          if(calls.length===1){g=1;return r.fulfill({status:503,contentType:'application/json',body:'{"message":"lost response"}'});}
          return r.fulfill({status:200,contentType:'application/json',body:'{"generation":1}'});
        });
        await p.waitForFunction(()=>booted&&Store.info().idb&&!Cloud.info().busy);
        const first=await p.evaluate(async()=>{
          window.prompt=msg=>msg.includes('اسم الشركة')?'شركة الاختبار':'سبب الاختبار';
          let error;try{await Cloud.restoreVerifiedSnapshot(7);}catch(e){error=e.message;}
          const disk=JSON.parse(localStorage.getItem('daftar-cloud-v1'));
          return {error,pending:Cloud.info().verifiedRestorePending,request:disk.verifiedRestoreRequests?.['c1/u-owner']};
        });
        assert.match(first.error,/lost response/);
        assert.equal(first.pending,true);
        assert.equal(first.request.p_snapshot_id,7);
        assert.equal(first.request.p_expected_generation,0);
        assert.equal('p_records' in first.request,false);
        await p.reload();
        await p.waitForFunction(()=>typeof booted!=='undefined'&&booted&&window.Cloud&&Cloud.info().verifiedRestorePending&&!Cloud.info().busy,null,{timeout:15000});
        const persisted=await p.evaluate(()=>JSON.parse(localStorage.getItem('daftar-cloud-v1')).verifiedRestoreRequests?.['c1/u-owner']);
        assert.deepEqual(persisted,first.request);
        assert.equal(await p.evaluate(()=>Cloud.restoreVerifiedSnapshot(null)),true);
        assert.equal(calls.length,2);
        assert.deepEqual(calls[0],calls[1]);
        assert.equal(await p.evaluate(()=>Cloud.info().verifiedRestorePending),false);
      }finally{await p.context().close();}
    }
  }
];
