'use strict';
// ALN-004: two independent browser contexts; shared in-memory fake cloud.
// Never use the production endpoint. No customer data. No production writes.
const assert = require('node:assert/strict');
const {page,OWNER,REP} = require('./helpers');
const {versionedMock} = require('./qa-mock');
const mockUrl='https://aln004-qa.supabase.co';
const repName='محمد';
const kinds=['accounts','items','groups','invoices','vouchers','entries','transfers'];
const copy=x=>JSON.parse(JSON.stringify(x));
function sharedCloud(fixture) {
  const rows=new Map(), attempts=new Map(), versions=versionedMock();
  const key=r=>r.kind+'/'+r.id;
  const put=r=>{const s=versions.put(r);rows.set(key(s),s);};
  const refresh=()=>{rows.clear();for(const s of versions.rows.values())rows.set(key(s),s);};
  for(const kind of kinds) for(const d of fixture[kind]) put({company_id:'c1',kind,id:d.id,data:d,deleted:false});
  for(const kind of ['settings','seq']) put({company_id:'c1',kind,id:'main',data:fixture[kind],deleted:false});
  const cloud={rows,attempts,loseAck:false,lost:0};
  cloud.attach=async p=>{
    const fallback=p.cloud.handler;
    await p.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()),m=req.method();
      if(u.origin===new URL(p.url()).origin)return route.fallback();
      if(u.origin!==mockUrl)return route.abort();
      if(u.pathname==='/rest/v1/rpc/save_records_if_current' && m==='POST') {
        const b=JSON.parse(req.postData()||'{}');
        assert.equal(b.p_company,'c1');
        for(const r of b.p_records)attempts.set(key(r),(attempts.get(key(r))||0)+1);
        const result=versions.save(b.p_company,b.p_records);
        refresh();
        if(cloud.loseAck && result.body.status==='saved' && b.p_records.some(r=>r.kind==='invoices')) {
          cloud.lost++;return route.abort('failed');
        }
        return route.fulfill({status:result.statusCode,contentType:'application/json',body:JSON.stringify(result.body)});
      }
      if(u.pathname==='/rest/v1/records' && m==='POST'){
        const data=JSON.parse(req.postData()||'[]');
        assert.ok(data.every(r=>r.company_id==='c1'));
        assert.ok(data.every(r=>!['invoices','vouchers'].includes(r.kind)),'financial writes bypassed versioned RPC');
        for(const r of data){attempts.set(key(r),(attempts.get(key(r))||0)+1);put(r);}
        if(cloud.loseAck && data.some(r=>r.kind==='invoices')){cloud.lost++;return route.abort('failed');}
        return route.fulfill({status:201,body:''});
      }
      if(u.pathname==='/rest/v1/records' && m==='GET' && !u.searchParams.has('updated_by')){
        const since=u.searchParams.get('updated_at');
        const result=[...rows.values()].filter(r=>(!since||r.updated_at>since.slice(3))&&(!u.searchParams.has('kind')||r.kind===u.searchParams.get('kind').slice(3))&&(!u.searchParams.has('id')||r.id===u.searchParams.get('id').slice(3)))
          .sort((a,b)=>a.updated_at.localeCompare(b.updated_at)||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
        assert.ok(result.length<1000,'fixture intentionally fits one page');
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
      }
      return fallback(route);
    });
  };
  return cloud;
}
async function pair(base,fn,roles=[OWNER,REP]){
  const seedPage=await page(base,{cloud:{...OWNER,url:mockUrl,key:'synthetic-key'},device:{serviceWorkers:'block'}});
  let fixture;
  try{
    fixture=await seedPage.evaluate(()=>{
      const d=seed();d.settings.company='ALN004 QA';d.settings.startDate='2026-01-01';
      d.accounts.push({id:'qa_customer',code:'112999',name:'QA customer',type:'asset',parent:'customers',group:false},
        {id:'qa_box',code:'1113',name:'QA representative cash',type:'asset',parent:'cashGroup',group:false,repBox:'محمد'});
      d.items.push({id:'qa_item',code:'1',name:'QA item',openQty:20,openCost:25,buyPrice:25,sellPrice:30});
      return d;
    });
  }finally{await seedPage.context().close();}
  const cloud=sharedCloud(fixture), opened=[];
  try{
    for(const role of roles){
      const p=await page(base,{cloud:{...role,url:mockUrl,key:'synthetic-key',fullPull1:1,fullPull2:1},ls:{
        'daftar-db-v1':JSON.stringify(fixture),'daftar_rep_name':repName
      }});
      opened.push(p);await cloud.attach(p);
      await p.waitForFunction(()=>booted&&window.Cloud&&Cloud.info().linked&&db.items.some(i=>i.id==='qa_item'));
      assert.equal(await p.evaluate(()=>Store.info().idb),true);
      assert.equal(await p.evaluate(()=>isSeller()),role===REP);
      await p.waitForFunction(()=>!Cloud.info().busy);
      await p.evaluate(()=>Cloud.sync(true));
      await p.waitForFunction(()=>!Cloud.info().busy);
    }
    await fn(opened[0],opened[1],cloud);
    for(const p of opened)assert.deepEqual(p.errors,[]);
  }finally{for(const p of opened)await p.context().close();}
}
const pending=p=>p.evaluate(()=>Cloud.info().pending);
async function sync(p){
  await p.waitForFunction(()=>!Cloud.info().busy&&!window.__savingDocument);
  await p.evaluate(()=>Cloud.sync(true));
  await p.waitForFunction(()=>!Cloud.info().busy);
}
async function settle(p){
  for(let i=0;i<5;i++){await sync(p);if(await pending(p)===0)return;}
  assert.equal(await pending(p),0,'queue did not drain');
}
const financial=p=>p.evaluate(()=>{
  const r=rollAll();
  const bal=id=>r2(natural(acc(id),r[id]));
  const inv=db.invoices.map(i=>({id:i.id,no:i.no,rep:i.rep||'',net:invTotals(i).net})).sort((a,b)=>a.id.localeCompare(b.id));
  const vouchers=db.vouchers.map(v=>({id:v.id,inv:v.inv||'',amount:v.amount})).sort((a,b)=>a.id.localeCompare(b.id));
  return {inv,vouchers,qty:engine().stock.qa_item.qty,debt:bal('qa_customer'),cash:bal('qa_box')};
});
async function saveSynthetic(p,id,qty){
  return p.evaluate(async({id,qty})=>{
    const rep=isSeller()?myRep():'';
    const d={id,type:'sale',...newNo('sale'+(rep?'@'+rep:'')),date:today(),created:Date.now(),
      pay:'credit',party:'qa_customer',cashAcc:'',cur:'base',rate:'',discount:0,addition:0,
      lines:[{item:'qa_item',qty,price:30,cp:''}],...(rep?{rep}:{})};
    db.invoices.push(d);
    if(!(await saveConfirmed()))throw new Error('local save failed');
    return d.id;
  },{id,qty});
}
module.exports=[
  {
    name:'ALN-004: real invoice UI saves offline with linked receipt; offline reload, reconnect and shared ledger match',
    fn:base=>pair(base,async(owner,rep,cloud)=>{
      // Cache the real app before disconnecting. SW does not handle cross-origin API.
      await rep.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:15000});
      await rep.context().setOffline(true);
      assert.equal(await rep.evaluate(()=>navigator.onLine),false);
      await rep.evaluate(()=>{
        localStorage.setItem('daftar_draft_sale',JSON.stringify({
          lines:[{item:'qa_item',qty:2,price:30}],payment:10,at:Date.now(),
          inv:{date:today(),pay:'credit',party:'qa_customer',cashAcc:'qa_box',cur:'base',discount:0,addition:0}
        }));
        booted=false;
      });
      await rep.go('#/invoice/new?type=sale');
      await rep.closeDlg();
      // Keep fixture inside the actual 20% purchase/sale price guard, and verify
      // the draft really contains the intended credit transaction before saving.
      const fields=await rep.evaluate(()=>({
        party:document.querySelector('[name=party]').value,
        pay:document.querySelector('[name=pay]').value,
        payment:Number(document.querySelector('[name=payment]').value),
        priceAllowed:!priceBad(30,db.items.find(i=>i.id==='qa_item').buyPrice),
        canSave:canSaveDocument()
      }));
      assert.deepEqual(fields,{party:'qa_customer',pay:'credit',payment:10,priceAllowed:true,canSave:true});
      await rep.locator('[data-act=save]').click();
      try {
        await rep.waitForFunction(()=>db.invoices.length===1&&db.vouchers.length===1&&!window.__savingDocument,null,{timeout:10000});
      } catch(e) {
        const diagnostic=await rep.evaluate(()=>({toast:document.getElementById('toast').textContent,
          invoiceCount:db.invoices.length,voucherCount:db.vouchers.length,saving:!!window.__savingDocument}));
        throw new Error('Offline UI did not confirm both documents: '+JSON.stringify(diagnostic),{cause:e});
      }
      const local=await financial(rep);
      assert.equal(local.qty,18);assert.equal(local.debt,50);assert.equal(local.cash,10);
      assert.equal(local.vouchers[0].inv,local.inv[0].id);
      assert.ok(await pending(rep)>0);
      assert.equal(cloud.rows.has('invoices/'+local.inv[0].id),false);
      // Return home before reload so reconnect can pull on both devices.
      await rep.go('#/');
      await rep.reload({timeout:15000});
      await rep.waitForFunction(()=>window.Cloud&&booted&&db.invoices.length===1,null,{timeout:15000});
      assert.equal(await rep.evaluate(()=>navigator.onLine),false);
      assert.deepEqual(await financial(rep),local);
      assert.ok(await pending(rep)>0);
      await rep.context().setOffline(false);
      await settle(rep);await settle(owner);await settle(rep);
      assert.deepEqual(await financial(owner),local);
      assert.deepEqual(await financial(rep),local);
      assert.equal(cloud.rows.get('vouchers/'+local.vouchers[0].id).data.inv,local.inv[0].id);
      assert.equal(await pending(rep),0);
    })
  },
  {
    name:'ALN-004: committed invoice with lost server acknowledgement is retried by stable ID without duplicate ledger effect',
    fn:base=>pair(base,async(owner,rep,cloud)=>{
      cloud.loseAck=true;
      await rep.context().setOffline(true);
      const id=await saveSynthetic(rep,'qa_lost_ack',3);
      await rep.context().setOffline(false);
      await sync(rep);
      assert.ok(cloud.lost>0,'fault did not occur');
      assert.ok(cloud.rows.has('invoices/'+id),'server did not commit before losing reply');
      assert.ok(await pending(rep)>0,'unacknowledged document was dropped');
      cloud.loseAck=false;
      await settle(rep);await settle(owner);
      assert.ok(cloud.attempts.get('invoices/'+id)>=2,'retry not observed');
      const result=await financial(owner);
      assert.equal(result.inv.length,1);assert.equal(result.inv[0].id,id);
      assert.equal(result.debt,90);assert.equal(result.qty,17);
      assert.deepEqual(await financial(rep),result);
    })
  },
  {
    name:'ALN-004: simultaneous disconnected manager and representative sales converge on both devices',
    fn:base=>pair(base,async(owner,rep,cloud)=>{
      await Promise.all([owner.context().setOffline(true),rep.context().setOffline(true)]);
      await Promise.all([saveSynthetic(owner,'qa_owner_sale',4),saveSynthetic(rep,'qa_rep_sale',3)]);
      assert.ok(await pending(owner)>0);assert.ok(await pending(rep)>0);
      await Promise.all([owner.context().setOffline(false),rep.context().setOffline(false)]);
      await Promise.all([settle(owner),settle(rep)]);
      await settle(owner);await settle(rep);
      const result=await financial(owner);
      assert.deepEqual(result.inv.map(i=>i.id),['qa_owner_sale','qa_rep_sale']);
      assert.equal(result.debt,210);assert.equal(result.qty,13);assert.equal(result.cash,0);
      assert.deepEqual(await financial(rep),result);
      assert.equal([...cloud.rows.values()].filter(r=>r.kind==='invoices'&&!r.deleted).length,2);
    })
  },
  {
    name:'ALN-015: stale offline update cannot resurrect a deleted invoice; pending edit survives reload',
    fn:base=>pair(base,async(a,b,cloud)=>{
      const id=await saveSynthetic(a,'qa_deleted_conflict',1);
      await settle(a);await settle(b);
      assert.equal((await financial(b)).inv.length,1);
      await b.context().setOffline(true);
      await b.evaluate(async id=>{
        db.invoices.find(x=>x.id===id).lines[0].qty=2;
        if(!await saveConfirmed())throw Error('offline edit failed');
      },id);
      await a.evaluate(async id=>{
        db.invoices=db.invoices.filter(x=>x.id!==id);
        if(!await saveConfirmed())throw Error('delete failed');
      },id);
      await settle(a);
      assert.equal(cloud.rows.get('invoices/'+id).deleted,true);
      await b.context().setOffline(false);await sync(b);
      assert.equal(cloud.rows.get('invoices/'+id).deleted,true);
      assert.ok(await pending(b)>0);
      assert.equal(await b.evaluate(id=>db.invoices.find(x=>x.id===id).lines[0].qty,id),2);
      await b.waitForSelector('#documentConflictBar');
      await b.context().setOffline(true);await b.reload({timeout:15000});
      await b.waitForFunction(()=>window.Cloud&&booted);
      assert.equal(await b.evaluate(id=>db.invoices.find(x=>x.id===id).lines[0].qty,id),2);
      assert.ok(await pending(b)>0);
      assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('daftar-cloud-v1')).docConflict.id),id);
    },[OWNER,OWNER])
  },
  {
    name:'ALN-015: stale receipt rolls back linked invoice edit as one batch',
    fn:base=>pair(base,async(a,b,cloud)=>{
      const id=await saveSynthetic(a,'qa_atomic_inv',1);
      await a.evaluate(async id=>{
        db.vouchers.push({id:'qa_atomic_receipt',type:'receipt',no:1,date:today(),created:Date.now(),acc:'qa_customer',cashAcc:'cash',amount:5,cur:'base',inv:id});
        if(!await saveConfirmed())throw Error('receipt save failed');
      },id);
      await settle(a);await settle(b);
      await b.context().setOffline(true);
      await b.evaluate(async id=>{
        db.invoices.find(x=>x.id===id).lines[0].qty=3;
        db.vouchers.find(x=>x.id==='qa_atomic_receipt').amount=7;
        if(!await saveConfirmed())throw Error('offline paired edit failed');
      },id);
      await a.evaluate(async()=>{
        db.vouchers.find(x=>x.id==='qa_atomic_receipt').amount=6;
        if(!await saveConfirmed())throw Error('receipt edit failed');
      });
      await settle(a);
      await b.context().setOffline(false);await sync(b);
      assert.equal(cloud.rows.get('invoices/'+id).data.lines[0].qty,1);
      assert.equal(cloud.rows.get('vouchers/qa_atomic_receipt').data.amount,6);
      assert.ok(await pending(b)>=2);
      await b.waitForSelector('#documentConflictBar');
    },[OWNER,OWNER])
  }
];
