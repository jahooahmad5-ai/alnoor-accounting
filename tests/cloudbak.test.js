'use strict';
// النسخ الاحتياطية اليومية على السحابة (بتضل إذا ضاع الموبايل)
const assert = require('assert');
const { page, OWNER, REP } = require('./helpers');

const addData = p => p.evaluate(async () => {
  for (let i = 0; i < 5; i++) db.items.push({ id: 'cb' + i, name: 'مادة ' + i, sellPrice: 1000 });
  save(); await Store.flush();
});
const syncNow = async p => { await p.evaluate(() => Cloud.sync(true)); await p.waitForTimeout(1200); };

module.exports = [
  {
    name: 'نسخة وحدة باليوم بتنرفع مضغوطة بعد المزامنة، والأقدم من 30 يوم بتنمسح',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.waitForTimeout(1200);
      assert.strictEqual(p.cloud.backups.length, 0, 'ما منرفع نسخة فاضية');
      p.cloud.backups.push({ day: '2020-01-01', data: 'js:{}', size: 3, info: {} });
      await addData(p); await syncNow(p);
      const today = await p.evaluate(() => today());
      assert.deepStrictEqual(p.cloud.backups.map(b => b.day), [today], 'نسخة اليوم بس (القديمة انمسحت)');
      const b = p.cloud.backups[0];
      assert.ok(b.data.startsWith('gz:'), 'لازم تكون مضغوطة');
      assert.strictEqual(b.info.items, 5);
      const back = await p.evaluate(d => Cloud.backupGet(d).then(x => x.items.length), today);
      assert.strictEqual(back, 5, 'النسخة بترجع متل ما هي');
      // مزامنة تانية بنفس اليوم ما بتكتب فوقها
      await p.evaluate(async () => { db.items.push({ id: 'later', name: 'بعدين' }); save(); await Store.flush(); });
      await syncNow(p);
      assert.strictEqual(p.cloud.backups.length, 1);
      assert.strictEqual(await p.evaluate(d => Cloud.backupGet(d).then(x => x.items.length), today), 5);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'الرجوع لنسخة السحابة موقوف لحماية الأجهزة الأخرى، وتذكير النسخ الخارجية يبقى فعالاً',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await addData(p); await syncNow(p);
      await p.go('#/'); await p.evaluate(() => route()); await p.waitForTimeout(300);
      // نسخة السحابة لحالها ما بتكفي: لازم نسخة برا السحابة كل أسبوع
      assert.match(await p.text('#homeSync ~ [data-act=backup]'), /لا توجد أي نسخة خارج السحابة/);
      await p.evaluate(() => { localStorage.setItem('daftar_last_backup', String(Date.now() - 3 * 864e5)); route(); }); await p.waitForTimeout(200);
      assert.match(await p.text('#homeSync ~ [data-act=backup]'), /من 3 يوم ✓/);
      await p.evaluate(() => { localStorage.setItem('daftar_last_backup', String(Date.now() - 8 * 864e5)); route(); }); await p.waitForTimeout(200);
      assert.match(await p.text('#homeSync ~ [data-act=backup]'), /مضى أكثر من أسبوع دون نسخة خارج السحابة/);
      assert.ok(await p.locator('[data-act=backup].warn').count(), 'لازم يكون برتقالي');
      await p.evaluate(async () => { db.items.push({ id: 'new1', name: 'جديدة' }); save(); await Store.flush(); });
      await p.go('#/settings'); await p.waitForTimeout(800);
      assert.strictEqual(await p.locator('#cloudBk .bk-row').count(), 1);
      await syncNow(p);
      await p.waitForFunction(()=>!Cloud.info().busy&&Cloud.info().pending===0);
      const before=await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')}));
      p.cloud.pushed.length=0;
      await p.locator('#cloudBk [data-cb=back]').click();
      await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('موقوفان مؤقتاً'));
      assert.deepStrictEqual(await p.evaluate(async()=>({live:JSON.stringify(db),disk:await Store.get('daftar-db-v1'),pre:await Store.get('bak:pre')})),before);
      assert.strictEqual(p.cloud.pushed.length,0);
      assert.ok(await p.locator('#cloudBk [data-cb=dl]').count());
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: '«نسخة هلق» بتكتب فوق نسخة اليوم',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await addData(p); await syncNow(p);
      await p.evaluate(async () => { db.items.push({ id: 'x9', name: 'زيادة' }); save(); await Store.flush(); });
      await p.go('#/settings'); await p.waitForTimeout(800);
      await p.locator('#cloudBk [data-cb=now]').click(); await p.waitForTimeout(1000);
      assert.strictEqual(p.cloud.backups.length, 1);
      assert.strictEqual(p.cloud.backups[0].info.items, 6);
    },
  },
  {
    name: 'المندوب ما بيرفع نسخ ولا بيشوفها، وإذا الجدول ناقص في شرح',
    fn: async base => {
      const r = await page(base, { cloud: REP });
      await addData(r); await syncNow(r);
      assert.strictEqual(r.cloud.backups.length, 0);

      const o = await page(base, { cloud: OWNER, cloudOpts: { noBackups: true } });
      await addData(o); await syncNow(o);
      await o.go('#/settings'); await o.waitForTimeout(800);
      assert.ok((await o.text('#cloudBk')).includes('supabase.sql'), 'لازم يقلّو يشغّل supabase.sql');
      assert.deepStrictEqual(o.errors, []);
    },
  },
];
