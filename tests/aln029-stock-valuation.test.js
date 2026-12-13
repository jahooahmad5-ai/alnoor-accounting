'use strict';
const assert=require('node:assert/strict');
const {page,OWNER}=require('./helpers');
module.exports=[{
 name:'ALN-029: negative stock shows movement-based value without rewriting journal',
 fn:async base=>{
  const p=await page(base,{cloud:OWNER,device:{serviceWorkers:'block'}});
  try{
   await p.waitForFunction(()=>window.Cloud&&Cloud.info().owner&&booted);
   await p.context().setOffline(true);
   const v=await p.evaluate(async()=>{
    db=seed();
    db.items.push({id:'qa-stock',code:'QA029',name:'QA029 stock',openQty:0,openCost:0,buyPrice:8,sellPrice:10});
    const doc=(id,type,qty,price,created)=>({id,no:created,type,date:'2026-12-01',created,pay:'cash',cashAcc:'cash',cur:'base',lines:[{item:'qa-stock',qty,price}]});
    db.invoices=[doc('p','purchase',20,9,1),doc('s','sale',10,10,2)];
    _eng=null;_acc=null;
    const ret={...doc('r','saleReturn',2,10,3),returnOf:'s'};
    ret.costPosting=createLinkedReturnPosting(ret);
    db.invoices.push(ret,doc('s2','sale',10,10,4),doc('s3','sale',6,10,5));
    _eng=null;_acc=null;
    await save();await Store.flush();
    const e=engine(),r=inventoryBookReview(e);
    return {qty:e.stock['qa-stock'].qty,avg:e.stock['qa-stock'].avg,book:r.byItem['qa-stock'],ledger:r.ledger,unallocated:r.unallocated};
   });
   assert.deepEqual(v,{qty:-4,avg:9,book:-32,ledger:-32,unallocated:0});
   await p.go('#/report/stock');
   await p.waitForFunction(()=>document.body.textContent.includes('القيمة الدفترية'));
   assert.match(await p.text(),/QA029 stock/);
   assert.match(await p.text(),/فروقات تقييم تحتاج مراجعة/);
   assert.match(await p.text(),/دفتري: -32/);
   await p.go('#/items');
   assert.match(await p.text(),/القيمة الدفترية للمخزون/);
   assert.match(await p.text(),/QA029 stock/);
   assert.match(await p.text(),/-32/);
   assert.deepEqual(p.errors,[]);
  }finally{await p.context().close();}
 }
}];
