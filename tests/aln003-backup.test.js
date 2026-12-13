'use strict';
// ALN-003 — synthetic fixtures only; helper intercepts Supabase requests.
const assert = require('node:assert/strict');
const { page, OWNER } = require('./helpers');

// A signed-out session is intentionally locked by needLogin(). Use the same
// synthetic owner and fake API as the existing cloud tests, never production.
// The mock origin also ensures the real configured Supabase project is not used.
const ownerPage = async base => {
  const p = await page(base, {
    cloud: {...OWNER, url:'https://aln003-qa.supabase.co', key:'synthetic-test-key'},
    device:{serviceWorkers:'block'}
  });
  try {
    await p.waitForFunction(() => Cloud.info().owner && !needLogin() && booted, null, {timeout:10000});
    return p;
  } catch (e) { await p.context().close(); throw e; }
};
const settings = async p => {
  await p.go('#/settings');
  await p.locator('#imp').waitFor({state:'attached',timeout:5000});
  assert.equal(await p.evaluate(() => Cloud.info().owner && !needLogin() && Store.info().idb), true);
};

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
      const p=await ownerPage(base);
      try {
        const fixture=await sample(p);
        await p.evaluate(async d=>{db=d;if(!(await save())||!(await Store.flush()))throw new Error('fixture save failed');},fixture);
        const before=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        await settings(p);
        await upload(p,mutate(JSON.parse(JSON.stringify(fixture))));
        await p.waitForFunction(()=>document.getElementById('toast').textContent === 'الملف غير صالح');
        const after=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        assert.deepEqual(after,before);
        assert.deepEqual(p.errors,[]);
      } finally {await p.context().close();}
    }
  })),
  {
    name:'ALN-003: linked company refuses restore both with and without local pending operations',
    fn:async base=>{
      const p=await ownerPage(base);
      try {
        const fixture=await sample(p);
        await p.waitForFunction(()=>!Cloud.info().busy);
        await p.evaluate(async d=>{db=d;if(!(await save())||!(await Store.flush()))throw new Error('fixture save failed');},fixture);
        const expected=await p.evaluate(snapshot);
        assert.equal(expected.stock['qa-item'].qty,8);
        await p.evaluate(()=>Cloud.sync(true));
        await p.waitForFunction(()=>Cloud.info().pending===0&&!Cloud.info().busy);
        await p.context().setOffline(true);
        await p.evaluate(async()=>{db.invoices=[];db.vouchers=[];db.settings.company='QA later state';if(!(await save())||!(await Store.flush()))throw new Error('later state save failed');});
        const later=await p.evaluate(()=>JSON.parse(JSON.stringify(db)));
        // A connected company must not replace unsent work. First prove the
        // new safeguard refuses a restore, then drain the queue and retry.
        assert.ok(await p.evaluate(()=>Cloud.info().pending>0),'fixture must have pending operations');
        const beforeBlocked=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        await settings(p);
        await upload(p,fixture);
        await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('عمليات معلّقة أو مراجعة غير مكتملة'));
        assert.deepEqual(await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')})),beforeBlocked);
        await p.context().setOffline(false);
        for(let i=0;i<5;i++){
          await p.waitForFunction(()=>!Cloud.info().busy);
          await p.evaluate(()=>Cloud.sync(true));
          if(!(await p.evaluate(()=>Cloud.info().pending)))break;
        }
        await p.waitForFunction(()=>Cloud.info().pending===0&&!Cloud.info().busy);
        await settings(p);
        const cleanBefore=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
        p.cloud.pushed.length=0;
        await p.locator('#imp').setInputFiles([]);
        await upload(p,fixture);
        await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('موقوفان مؤقتاً'));
        assert.deepEqual(await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')})),cleanBefore);
        assert.equal(await p.evaluate(()=>Cloud.info().pending),0);
        assert.equal(p.cloud.pushed.length,0);
        const scoped=await p.evaluate(d=>backupFilePayload(d),fixture);
        assert.equal(scoped.company,'c1');
        assert.equal(scoped.format,'alnoor-company-backup-v1');
        await p.locator('#imp').setInputFiles([]);
        await upload(p,{...scoped,company:'c-other'});
        await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('النسخة تخص شركة أخرى'));
        assert.deepEqual(await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')})),cleanBefore);
        assert.equal(p.cloud.pushed.length,0);
        await p.locator('#imp').setInputFiles([]);
        await upload(p,scoped);
        await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('موقوفان مؤقتاً'));
        assert.equal(p.cloud.pushed.length,0);
        assert.deepEqual(p.errors,[]);
      } finally {await p.context().close();}
    }
  },
  {
    name:'ALN-003: unlinked local restore preserves full ledger and pre-restore rescue copy',
    fn:async base=>{
      const p=await page(base,{cloud:null,device:{serviceWorkers:'block'}});
      try {
        await p.waitForFunction(()=>booted && Store.info().idb && !Cloud.info().company);
        const fixture=await sample(p);
        await p.evaluate(async d=>{db=d;if(!(await save())||!(await Store.flush()))throw Error('fixture save failed');},fixture);
        const expected=await p.evaluate(snapshot);
        assert.equal(expected.stock['qa-item'].qty,8);
        await p.evaluate(async()=>{db.invoices=[];db.vouchers=[];db.settings.company='QA later state';if(!(await save())||!(await Store.flush()))throw Error('later save failed');});
        const later=await p.evaluate(()=>JSON.parse(JSON.stringify(db)));
        assert.equal(await p.evaluate(d=>replaceLedgerSafely(d),fixture),true);
        assert.deepEqual(await p.evaluate(snapshot),expected);
        const saved=await p.evaluate(async()=>({disk:JSON.parse(await Store.get('daftar-db-v1')),rescue:JSON.parse(await Store.get('bak:pre')).db}));
        assert.deepEqual(saved.disk,expected.db);assert.deepEqual(saved.rescue,later);
        assert.equal(p.cloud.pushed.length,0);
        await p.reload();
        // Dynamic verified scripts load asynchronously after document load.
        // An undeclared booted/db is not a failed ledger restore; keep polling
        // until initialization completes, then require the original assertions.
        await p.waitForFunction(()=>typeof booted!=='undefined'&&booted&&typeof db!=='undefined'&&window.Store&&window.Cloud&&db.invoices.some(i=>i.id==='qa-invoice'),null,{timeout:15000});
        assert.deepEqual(await p.evaluate(snapshot),expected);
        const afterReload=await p.evaluate(async()=>({disk:JSON.parse(await Store.get('daftar-db-v1')),rescue:JSON.parse(await Store.get('bak:pre')).db}));
        assert.deepEqual(afterReload.disk,expected.db);
        assert.deepEqual(afterReload.rescue,later);
        assert.equal(p.cloud.pushed.length,0);
        assert.deepEqual(p.errors,[]);
      } finally {await p.context().close();}
    }
  }
];
