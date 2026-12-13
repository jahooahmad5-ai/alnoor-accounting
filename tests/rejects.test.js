'use strict';
// تعديلات المندوب يلي انرفضت (المدير كان عدّل نفس الفاتورة قبله): ما بتضيع، بتوصل للمدير يقرّر
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const inv = (lines, extra = {}) => ({ id: 'inv1', type: 'sale', no: 12, date: '2026-12-01', pay: 'cash', cashAcc: 'cash', party: '', cur: 'base', rate: '', lines, discount: 0, addition: 0, rep: 'محمد', created: 1, ...extra });
const ITEMS = () => { db.items.push({ id: 'it1', code: '1', name: 'بسكوت', sellPrice: 1000, buyPrice: 800, openQty: 50 }, { id: 'it2', code: '2', name: 'شاي', sellPrice: 500, buyPrice: 400, openQty: 50 }); };
const rej = (id, data, extra = {}) => ({ id, kind: 'invoices', rec_id: 'inv1', data, rep: 'محمد', created_at: '2026-12-03T10:00:00Z', ...extra });

module.exports = [
  ...[true,false].map(manual=>({
    name: 'موبايل المندوب: التعديل المرفوض يُرسل للمدير ويبقى محفوظاً محلياً — '+(manual?'مزامنة يدوية':'مزامنة تلقائية'),
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' }, cloudOpts: { denyIds: ['inv1'] } });
      try{
        await p.waitForFunction(()=>typeof booted!=='undefined'&&booted&&!Cloud.info().busy);
        // Observe actual visible DOM toast changes before saving, rather than a
        // single snapshot after an arbitrary delay. No mocked toast function.
        await p.evaluate(()=>{
          const el=document.getElementById('toast');
          window.__qaDeniedWarnings=[];
          const obs=new MutationObserver(()=>{
            if(el.classList.contains('show')&&el.textContent.includes('تعديل مرفوض للمراجعة'))
              window.__qaDeniedWarnings.push(el.textContent);
          });
          obs.observe(el,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']});
        });
        await p.evaluate(async ({i,manual})=>{
          db.invoices.push(i);
          const saved=save();
          // Start the requested sync in the same JS turn as track(), before
          // its scheduled sync can consume the pending document.
          const sync=Cloud.sync(manual);
          if(!(await saved))throw Error('local save failed');
          await sync;
        },{i:inv([{ item:'it1',qty:5,price:1000 }]),manual});
        await p.waitForFunction(()=>window.__qaDeniedWarnings.length>0&&!Cloud.info().busy,null,{timeout:10000});
        assert.strictEqual(p.cloud.rejSent.length,1,'التعديل المرفوض لازم يوصل لجدول المدير');
        const r=p.cloud.rejSent[0];
        assert.deepStrictEqual([r.company_id,r.kind,r.rec_id,r.rep,r.data.lines[0].qty],['c1','invoices','inv1','محمد',5]);
        assert.match((await p.evaluate(()=>window.__qaDeniedWarnings)).join('\n'),/تعديل مرفوض للمراجعة/);
        assert.ok(await p.evaluate(()=>db.invoices.some(i=>i.id==='inv1')&&!!JSON.parse(localStorage.getItem('daftar-cloud-v1')).dirty['invoices/inv1']),'must preserve the denied local document');
        assert.ok(await p.evaluate(async()=>JSON.parse(await Store.get('daftar-db-v1')).invoices.some(i=>i.id==='inv1')));
        assert.strictEqual(await p.evaluate(()=> (JSON.parse(localStorage.getItem('daftar-cloud-v1')).rejQ||[]).length),0);
        // Automatic retry retains the rejection state and doesn't duplicate the
        // manager notice or repeatedly display the same warning.
        await p.evaluate(()=>{window.__qaDeniedWarnings=[];});
        await p.evaluate(()=>Cloud.sync(false));
        await p.waitForFunction(()=>!Cloud.info().busy);
        assert.strictEqual(p.cloud.rejSent.length,1);
        assert.deepStrictEqual(await p.evaluate(()=>window.__qaDeniedWarnings),[]);
        await p.evaluate(()=>Cloud.sync(true));
        await p.waitForFunction(()=>window.__qaDeniedWarnings.length>0&&!Cloud.info().busy,null,{timeout:10000});
        assert.strictEqual(p.cloud.rejSent.length,1);
        assert.deepStrictEqual(p.errors,[]);
      }finally{await p.context().close();}
    }
  })),
  {
    name: 'موبايل المندوب: إذا جدول المدير لسا ما انعمل، التعديل بيضل محفوظ وبينبعت بعدين',
    fn: async base => {
      const p = await page(base, { cloud: REP, ls: { daftar_rep_name: 'محمد' }, cloudOpts: { denyIds: ['inv1'], noRejects: true } });
      await p.evaluate(i => { db.invoices.push(i); save(); }, inv([{ item: 'it1', qty: 5, price: 1000 }]));
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      const q = await p.evaluate(() => JSON.parse(localStorage.getItem('daftar-cloud-v1')).rejQ || []);
      assert.strictEqual(q.length, 1, 'لازم يضل بالدور');
      assert.ok(await p.evaluate(()=>db.invoices.some(i=>i.id==='inv1')&&!!JSON.parse(localStorage.getItem('daftar-cloud-v1')).dirty['invoices/inv1']));
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المدير: شريط «تعديل من المندوب ما انقبل» ← صفحة الفرق ← «اعتمد تعديله» بيعدّل الفاتورة وبيرفعها',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { rejects: [rej(7, inv([{ item: 'it1', qty: 5, price: 1000 }, { item: 'it2', qty: 1, price: 500 }], { discount: 100 }))] } });
      await p.evaluate(([i, f]) => { new Function(f)(); db.invoices.push(i); save(); }, [inv([{ item: 'it1', qty: 2, price: 1000 }]), `(${ITEMS})()`]);
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      assert.match(await p.text('#rejBar'), /تعديل من المندوب ما انقبل/);
      await p.click('#rejBar'); await p.waitForTimeout(400);
      assert.match(p.url(), /#\/rejects/);
      const t = await p.text();
      assert.match(t, /فاتورة مبيع رقم 12/); assert.match(t, /مندوب: محمد/);
      assert.match(t, /بسكوت 2 × 1,000 5 × 1,000/, 'لازم تبيّن الكمية القديمة والجديدة');
      assert.match(t, /شاي — \(غير موجودة\) 1 × 500/);
      assert.match(t, /الحسم 0 100/);
      assert.match(t, /المجموع 2,000 ل\.س 5,400 ل\.س/);
      assert.strictEqual(await p.locator('#rejBar').count(), 0, 'الشريط بيختفي بصفحة التعديلات');
      await p.click('[data-act=ok]'); await p.waitForTimeout(500);
      const d = await p.evaluate(() => db.invoices.find(i => i.id === 'inv1'));
      assert.deepStrictEqual(d.lines.map(l => l.qty), [5, 1]); assert.strictEqual(d.discount, 100);
      assert.deepStrictEqual(p.cloud.rejDeleted, [7]);
      assert.match(await p.text(), /لا يوجد شيء بانتظارك/);
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(400);
      assert.ok(p.cloud.pushed.some(r => r.id === 'inv1' && r.data.lines[0].qty === 5), 'تعديل المندوب المعتمد لازم يرتفع للسحابة');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المدير: «تجاهل» بيخلّي نسختك ويشيل التعديل — وتعديلين لنفس الفاتورة بيبيّن الأحدث وبينشالوا سوا',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { rejects: [rej(3, inv([{ item: 'it1', qty: 3, price: 1000 }])), rej(4, inv([{ item: 'it1', qty: 9, price: 1000 }]))] } });
      await p.evaluate(([i, f]) => { new Function(f)(); db.invoices.push(i); save(); }, [inv([{ item: 'it1', qty: 2, price: 1000 }]), `(${ITEMS})()`]);
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      await p.go('#/rejects');
      assert.strictEqual(await p.locator('.rej-row').count(), 1);
      assert.match(await p.text(), /2 × 1,000 9 × 1,000/, 'لازم يبيّن آخر تعديل');
      await p.click('[data-act=no]'); await p.waitForTimeout(400);
      assert.strictEqual(await p.evaluate(() => db.invoices.find(i => i.id === 'inv1').lines[0].qty), 2, 'نسختك لازم تضل');
      assert.deepStrictEqual(p.cloud.rejDeleted.sort(), [3, 4]);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المدير: المندوب حاول يحذف ← «اعتمد» بيحذف الفاتورة',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { rejects: [rej(5, null)] } });
      await p.evaluate(([i, f]) => { new Function(f)(); db.invoices.push(i); save(); }, [inv([{ item: 'it1', qty: 2, price: 1000 }]), `(${ITEMS})()`]);
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      await p.go('#/rejects');
      assert.match(await p.text(), /حاول المندوب حذف/);
      await p.click('[data-act=ok]'); await p.waitForTimeout(400);
      assert.strictEqual(await p.evaluate(() => db.invoices.some(i => i.id === 'inv1')), false);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المدير: تعديل ملغوم أو غلط ما بيشغّل كود، والغلط بينشال لحاله بلا شريط',
    fn: async base => {
      const EVIL = '<img src=x onerror="window.__pwned=1">';
      const p = await page(base, { cloud: OWNER, cloudOpts: { rejects: [
        rej(1, inv([{ item: 'it1', qty: 4, price: 1000 }], { note: EVIL }), { rep: EVIL }),
        rej(2, { id: 'inv2', type: 'sale" onmouseover="x', no: 1, date: '2026-12-01', pay: 'cash', lines: [] }, { rec_id: 'inv2' }),
        rej(6, null, { rec_id: 'gone' }),
      ] } });
      await p.evaluate(([i, f]) => { new Function(f)(); db.invoices.push(i); save(); }, [inv([{ item: 'it1', qty: 2, price: 1000 }]), `(${ITEMS})()`]);
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(500);
      await p.go('#/rejects'); await p.waitForTimeout(200);
      assert.strictEqual(await p.locator('.rej-row').count(), 1, 'بس التعديل السليم بيطلع');
      assert.strictEqual(await p.evaluate(() => window.__pwned || 0), 0, 'الكود المخبّى اشتغل!');
      assert.deepStrictEqual(p.cloud.rejDeleted.sort(), [2, 6], 'الغلط لازم ينشال من السحابة');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'موبايل المدير: إذا الجدول لسا ما انعمل (ما شغّل supabase.sql) ما في شريط ولا أغلاط',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, cloudOpts: { noRejects: true } });
      await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(400);
      assert.strictEqual(await p.locator('#rejBar').count(), 0);
      await p.go('#/rejects');
      assert.match(await p.text(), /لا يوجد شيء بانتظارك/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
