'use strict';
// A fixed released baseline, never a moving main branch. All inputs are synthetic.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const cp=require('node:child_process');
const path=require('node:path');
const ROOT=path.join(__dirname,'..');
const BASE='274fb8f1a8fe62e1f83f06a2afab15c17ce22018';
const baseline=cp.execFileSync('git',['show',BASE+':app.js'],{cwd:ROOT,encoding:'utf8'});
const current=fs.readFileSync(path.join(ROOT,'app.js'),'utf8');
function context(source,data) {
  const box=vm.createContext({
    window:{},localStorage:{getItem:()=>data?JSON.stringify(data):null},
    repTag:d=>d&&d.rep?' — مندوب: '+d.rep:'',
    isSeller:()=>false
  });
  vm.runInContext(source,box,{timeout:10000});
  return box;
}
const seeded=JSON.parse(vm.runInContext('JSON.stringify(seed())',context(baseline)));
function fixture(n,scenario) {
  const d=structuredClone(seeded);
  d.settings.startDate='2026-01-01';
  d.settings.cars={'محمد':{since:1}};
  for(let i=0;i<20;i++) {
    d.items.push({id:'i'+i,name:'مادة '+i,openQty:scenario===1?0:15+i,openCost:10+i,buyPrice:scenario===1?0:10+i,sellPrice:20+i});
    d.accounts.push({id:'c'+i,code:'112'+(100+i),name:'زبون '+i,type:'asset',parent:'customers',group:false});
    d.accounts.push({id:'s'+i,code:'21'+(100+i),name:'مورد '+i,type:'liability',parent:'suppliers',group:false});
  }
  for(let i=0;i<n;i++) {
    const type=['purchase','sale','saleReturn','purchaseReturn'][i%4];
    const party=(['purchase','purchaseReturn'].includes(type)?'s':'c')+(i%20);
    const fx=i%5===0, date='2026-02-'+String(i%28+1).padStart(2,'0');
    const doc={id:'legacy_'+i,type,no:i+1,date,created:i+2,pay:i%3===0?'cash':'credit',party,cashAcc:'cash',
      cur:fx?'fx':'base',rate:fx?2.75:'',discount:i%7===0?0.25:0,addition:i%11===0?0.55:0,
      lines:[{item:'i'+(i%20),qty:scenario===1?40:1+i%7,price:8.37+i%19},{item:'i'+((i+1)%20),qty:2.5,price:6.25}]};
    if(type==='sale'&&i%3===0)doc.rep='محمد';
    d.invoices.push(doc);
    if(i%3===0)d.vouchers.push({id:'v'+i,no:i+1,type:'receipt',date,created:i+3,acc:'c'+i%20,cashAcc:'cash',amount:3.75,cur:fx?'fx':'base',rate:fx?2.75:''});
    if(i%17===0)d.transfers.push({id:'tr'+i,no:i+1,date,created:i+1,from:'shop',to:'car:محمد',lines:[{item:'i'+i%20,qty:2}]});
    if(i%23===0)d.entries.push({id:'e'+i,no:i+1,date,lines:[{acc:'cash',dr:5,cr:0},{acc:'capital',dr:0,cr:5}]});
  }
  return d;
}
function evaluate(source,data) {
  const box=context(source,data);
  return JSON.parse(vm.runInContext('JSON.stringify({data:db,entries:engine().entries,stock:engine().stock,moves:engine().moves,sums:sums(),roll:rollAll(),period:sums("2026-02-05","2026-02-20")})',box,{timeout:15000}));
}
for(const [n,scenario] of [[0,0],[24,0],[150,1],[1200,0]]) {
  const d=fixture(n,scenario), before=evaluate(baseline,d), after=evaluate(current,d);
  assert.deepStrictEqual(after,before,'Legacy ledger mismatch for '+n+' invoices / scenario '+scenario);
  assert.deepStrictEqual(after.data,d,'Legacy data changed during calculation');
  console.log('✓ original vs revised ledger identical: '+n+' synthetic invoices, '+d.vouchers.length+' vouchers, '+d.transfers.length+' transfers');
}
console.log('PASS: all legacy business data, journal entries, stock, movements and balances match the pinned original release.');
