'use strict';
// ALN-003 — synthetic fixtures only; helper intercepts Supabase requests.
const assert = require('node:assert/strict');
const { page } = require('./helpers');

const upload = (p, data) => p.locator('#imp').setInputFiles({
  name: 'synthetic-backup.json', mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(data))
});
const sample = async p => p.evaluate(() => {
  const d = seed();
  d.settings.company = 'ALN-003 synthetic fixture';
  d.settings.startDate = '2026-01-01';
  d.accounts.push({id:'qa-customer',code:'112999',name:'QA customer',type:'asset',parent:'customers',group:false});
  d.items.push({id:'qa-item',name:'QA item',openQty:10,openCost:10,buyPrice:10,sellPrice:30});
  d.invoices.push({id:'qa-invoice',type:'sale',no:1,date:'2026-02-01',created:1,pay:'credit',party:'qa-customer',cashAcc:'cash',cur:'base',discount:0,addition:0,lines:[{item:'qa-item',qty:2,price:30}]});
  d.vouchers.push({id:'qa-receipt',type:'receipt',no:1,date:'2026-02-02',created:2,acc:'qa-customer',cashAcc:'cash',amount:10,cur:'base'});
  d.seq.sale = 1;
  return d;
});
const snapshot = () => ({
  db:JSON.parse(JSON.stringify(db)), roll:rollAll(), stock:engine().stock,
  journal:engine().entries, totals:sums()
});
const invalid = [
  ['incomplete collections', () => ({accounts:[],invoices:[]})],
  ['null invoice record', d => ({...d,invoices:[null]})],
  ['missing invoice lines', d => {delete d.invoices[0].lines;return d;}],
  ['empty invoice lines', d => {d.invoices[0].lines=[];return d;}],
  ['invalid invoice line', d => {d.invoices[0].lines=[{}];return d;}],
];
module.exports = [
  ...invalid.map(([name,mutate]) => ({
    name:'ALN-003: rejects '+name+' through file restore, preserving live and stored data',
    fn:async base=>{
      const p=await page(base,{cloud:null});
      try {
        const fixture=await sample(p);
        await p.evaluate(async d=>{db=d;await save();await Store.flush();},fixture);
        const before=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        await p.go('#/settings');
        await upload(p,mutate(JSON.parse(JSON.stringify(fixture))));
        await p.waitForFunction(()=>document.body.innerText.includes('الملف غير صالح'));
        const after=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        assert.deepEqual(after,before);
        assert.deepEqual(p.errors,[]);
      } finally {await p.context().close();}
    }
  })),
  {
    name:'ALN-003: complete file restores invoices, vouchers, balances and stock after reload; rescue copy retains newer data',
    fn:async base=>{
      const p=await page(base,{cloud:null});
      try {
        const fixture=await sample(p);
        await p.evaluate(async d=>{db=d;await save();await Store.flush();},fixture);
        const expected=await p.evaluate(snapshot);
        assert.equal(expected.stock['qa-item'].qty,8);
        await p.evaluate(async()=>{db.invoices=[];db.vouchers=[];db.settings.company='QA later state';await save();await Store.flush();});
        const later=await p.evaluate(()=>JSON.parse(JSON.stringify(db)));
        await p.go('#/settings');
        await upload(p,fixture);
        await p.waitForFunction(()=>db.invoices.some(i=>i.id==='qa-invoice')&&!window.__savingDocument&&location.hash==='#/');
        assert.deepEqual(await p.evaluate(snapshot),expected);
        const saved=await p.evaluate(async()=>({disk:JSON.parse(await Store.get('daftar-db-v1')),rescue:JSON.parse(await Store.get('bak:pre')).db}));
        assert.deepEqual(saved.disk,expected.db);
        assert.deepEqual(saved.rescue,later);
        await p.reload();
        await p.waitForFunction(()=>typeof db!=='undefined'&&db.invoices.some(i=>i.id==='qa-invoice'));
        assert.deepEqual(await p.evaluate(snapshot),expected);
        assert.deepEqual(p.errors,[]);
      } finally {await p.context().close();}
    }
  }
];
