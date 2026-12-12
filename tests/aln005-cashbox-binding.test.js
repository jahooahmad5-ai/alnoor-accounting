'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','app','ui.js'),'utf8');
const selectSrc=src.slice(src.indexOf('function selectRepCashBox('),src.indexOf('const myBox ='));
const bindSrc=src.slice(src.indexOf('function bindApprovedRepBoxes('),src.indexOf('function ensureRepBox('));
const select=new Function(selectSrc+';return selectRepCashBox;')();
const own={id:'old',repBox:'QA Rep',repBoxUserId:'rep-1'};
const other={id:'other',repBox:'Other',repBoxUserId:'rep-2'};
const legacy={id:'legacy',repBox:'QA Rep'};
const cases=[
 ['own bound box',[own,other],'QA Rep','rep-1','old'],
 ['other user denied',[own,other],'QA Rep','rep-2',null],
 ['rename requires migration',[own,other],'New name','rep-1',null],
 ['unique legacy',[legacy],'QA Rep','rep-1','legacy'],
 ['duplicate legacy',[legacy,{...legacy,id:'dup'}],'QA Rep','rep-1',null],
 ['duplicate binding',[own,{...own,id:'dup'}],'QA Rep','rep-1',null],
 ['missing ID cannot select tagged box',[own],'QA Rep','',null],
 ['missing name',[own],'','rep-1',null],
 ['bound box preferred',[own,legacy],'QA Rep','rep-1','old']
];
const tests=cases.map(([name,boxes,label,id,expected])=>({name:'ALN-005 '+name,fn:async()=>assert.equal(select(boxes,label,id)?.id||null,expected)}));
const approved={name:'QA Rep',user_id:'rep-1'};
const bindCases=[
 ['preserve old ID and balance',[{...legacy,balance:450}],[approved],[{...legacy,balance:450,repBoxUserId:'rep-1'}],1],
 ['reject duplicate names',[legacy],[approved,{...approved,user_id:'rep-2'}],[legacy],0],
 ['do not reassign existing binding',[{...own,repBoxUserId:'rep-2'}],[approved],[{...own,repBoxUserId:'rep-2'}],0],
 ['do not rebind on renamed rep',[own,{id:'new',repBox:'New name'}],[{...approved,name:'New name'}],[own,{id:'new',repBox:'New name'}],0],
 ['reject multiple legacy boxes',[legacy,{...legacy,id:'dup'}],[approved],[legacy,{...legacy,id:'dup'}],0]
];
for(const [name,accounts,rows,expected,count] of bindCases) tests.push({name:'ALN-005 '+name,fn:async()=>{
 const db={accounts:structuredClone(accounts)};let saved=0;
 new Function('db','save',bindSrc+';return bindApprovedRepBoxes;')(db,()=>saved++)(rows);
 assert.deepEqual(db.accounts,expected);assert.equal(saved,count);
}});
module.exports=tests;
if(require.main===module)(async()=>{for(const t of tests){await t.fn();console.log('PASS',t.name)}})().catch(e=>{console.error(e);process.exitCode=1});
