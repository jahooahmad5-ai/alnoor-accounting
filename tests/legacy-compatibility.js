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
// Backup mode is local/read-only. Never print customer data or financial amounts.
const kinds=['accounts','items','groups','invoices','vouchers','entries','transfers'];
function readBackup(raw) {
  let d=JSON.parse(raw.replace(/^\uFEFF/,''));
  if(d && typeof d==='object' && d.db && typeof d.db==='object') d=d.db;
  if(!d || typeof d!=='object' || Array.isArray(d) || d.__salesProjection || d.format==='alnoor-period-ledger-v1' ||
     !Array.isArray(d.accounts) || !Array.isArray(d.invoices) || !d.settings || typeof d.settings!=='object' || Array.isArray(d.settings))
    throw new Error('Not a complete manager backup');
  for(const k of kinds) if(d[k]!==undefined && (!Array.isArray(d[k]) || d[k].some(x=>!x||typeof x!=='object'||Array.isArray(x))))
    throw new Error('Invalid collection: '+k);
  // This checks compatibility of legacy records only, not a backup already using new accounting rules.
  if((d.invoices||[]).some(x=>x.costPosting||x.returnOf) || (d.vouchers||[]).some(x=>x.fxSettlement))
    throw new Error('Backup already contains new accounting features');
  return d;
}
function compareBackup(d) {
  const before=evaluate(baseline,d), after=evaluate(current,d);
  const fields=['data','entries','stock','moves','sums','roll','period'];
  const mismatches=fields.filter(k=>!require('node:util').isDeepStrictEqual(before[k],after[k]));
  // Check that every supplied record and setting survives loading; adding a previously absent default is allowed.
  for(const k of kinds) if(d[k]!==undefined && !require('node:util').isDeepStrictEqual(d[k],after.data[k])) mismatches.push('input:'+k);
  if(!Object.entries(d.settings).every(([k,v])=>require('node:util').isDeepStrictEqual(after.data.settings[k],v))) mismatches.push('input:settings');
  if(d.seq!==undefined && !require('node:util').isDeepStrictEqual(d.seq,after.data.seq)) mismatches.push('input:seq');
  return {match:mismatches.length===0,mismatches,counts:Object.fromEntries(kinds.map(k=>[k,(d[k]||[]).length]))};
}
if(process.argv[2]==='--backup') {
  try {
    if(process.argv.length!==4) throw new Error('Specify a local JSON backup file');
    const filename=path.resolve(process.argv[3]);
    const raw=fs.readFileSync(filename,'utf8');
    const result=compareBackup(readBackup(raw));
    // No original backup content, account names, IDs, financial amounts or paths in logs.
    console.log(JSON.stringify(result,null,2));
    process.exit(result.match?0:1);
  } catch(e) { console.error('Backup comparison could not be completed. Verify the file format and run locally. No data was written.'); process.exit(2); }
}
if(process.argv.length>2) {console.error('Usage: node tests/legacy-compatibility.js [--backup LOCAL_FILE]');process.exit(2);}
for(const [n,scenario] of [[0,0],[24,0],[150,1],[1200,0]]) {
  const d=fixture(n,scenario), before=evaluate(baseline,d), after=evaluate(current,d);
  assert.deepStrictEqual(after,before,'Legacy ledger mismatch for '+n+' invoices / scenario '+scenario);
  assert.deepStrictEqual(after.data,d,'Legacy data changed during calculation');
  assert.equal(compareBackup(readBackup(JSON.stringify({db:d}))).match,true,'Backup mode must preserve the fixture');
  console.log('✓ original vs revised ledger identical: '+n+' synthetic invoices, '+d.vouchers.length+' vouchers, '+d.transfers.length+' transfers');
}
assert.throws(()=>readBackup(JSON.stringify({accounts:[],invoices:[],settings:{},__salesProjection:'c1'})));
assert.throws(()=>readBackup(JSON.stringify({format:'alnoor-period-ledger-v1',accounts:[],invoices:[],settings:{}})));
assert.throws(()=>readBackup('{invalid-json'));
console.log('PASS: all legacy business data, journal entries, stock, movements and balances match the pinned original release; local backup mode validated.');
