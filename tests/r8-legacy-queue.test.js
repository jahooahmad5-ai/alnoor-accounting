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

// Emulate a persisted legacy queue (no document revision metadata), then run
// the actual R8 browser client. This is not a physical-device upgrade test.
async function legacyReload(p){
  await p.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:15000});
  await p.go('#/');
  await p.evaluate(()=>{
    const key='daftar-cloud-v1',s=JSON.parse(localStorage.getItem(key));
    delete s.docVersions;delete s.docVersionCompany;delete s.docConflict;
    localStorage.setItem(key,JSON.stringify(s));
  });
  await p.reload({timeout:15000});
  await p.waitForFunction(()=>window.Cloud&&booted,null,{timeout:15000});
}
module.exports=[
 {name:'R8 upgrade: legacy offline new document remains durable and synchronizes once',
 fn:base=>pair(base,async(a,b,cloud)=>{
   await b.context().setOffline(true);
   const id=await saveSynthetic(b,'legacy_new_sale',2);
   assert.ok(await pending(b)>0);
   const before=await financial(b);
   await legacyReload(b);
   assert.deepEqual(await financial(b),before);
   assert.ok(await pending(b)>0);
   await b.context().setOffline(false);
   await settle(b);await settle(a);await settle(b);
   assert.deepEqual(await financial(a),before);
   assert.deepEqual(await financial(b),before);
   assert.equal([...cloud.rows.values()].filter(r=>r.kind==='invoices'&&!r.deleted).length,1);
   assert.equal(cloud.rows.get('invoices/'+id).data.lines[0].qty,2);
   assert.equal(await pending(b),0);
 },[OWNER,OWNER])},
 {name:'R8 upgrade: legacy pending edit without revision cannot overwrite server; survives reload',
 fn:base=>pair(base,async(a,b,cloud)=>{
   const id=await saveSynthetic(a,'legacy_edit_sale',1);
   await settle(a);await settle(b);
   await b.context().setOffline(true);
   await b.evaluate(async id=>{
     db.invoices.find(x=>x.id===id).lines[0].qty=3;
     if(!await saveConfirmed())throw Error('local edit not durable');
   },id);
   await legacyReload(b);
   assert.equal(await b.evaluate(id=>db.invoices.find(x=>x.id===id).lines[0].qty,id),3);
   await b.context().setOffline(false);await sync(b);
   assert.equal(cloud.rows.get('invoices/'+id).data.lines[0].qty,1);
   assert.ok(await pending(b)>0);
   await b.waitForSelector('#documentConflictBar');
   await b.context().setOffline(true);
   await b.reload({timeout:15000});
   await b.waitForFunction(()=>window.Cloud&&booted);
   assert.ok(await pending(b)>0);
   assert.equal(await b.evaluate(id=>db.invoices.find(x=>x.id===id).lines[0].qty,id),3);
   assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('daftar-cloud-v1')).docConflict.id),id);
 },[OWNER,OWNER])}
];