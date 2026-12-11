'use strict';
// نوافذ البحث والكيبورد: النافذة بتطلع فوق الكيبورد (مش تحته) والقائمة بتتمرّر جوّاها، وكل بحث جديد بيبلّش من أول القائمة
const assert = require('assert');
const { page, OWNER } = require('./helpers');

const H = 820; // طول شاشة الاختبار (helpers.js)
// كيبورد وهمي: الموبايل بيصغّر visualViewport بس مو الصفحة (innerHeight) — منبدّل visualViewport بكائن منتحكّم بطوله
const fakeVV = () => {
  const t = new EventTarget();
  Object.assign(t, { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, scale: 1, pageTop: 0, pageLeft: 0 });
  Object.defineProperty(window, 'visualViewport', { value: t, configurable: true });
};
const keyboard = (p, h, top = 0) => p.evaluate(([h, top]) => { visualViewport.height = h; visualViewport.offsetTop = top; visualViewport.dispatchEvent(new Event('resize')); }, [h, top]);
const box = (p, sel) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height }; }, sel);
const seedParties = n => {
  for (let i = 1; i <= n; i++) {
    db.accounts.push({ id: 'c' + i, code: String(112000 + i), name: 'زبون ' + i, type: 'asset', parent: 'customers', group: false });
    db.accounts.push({ id: 's' + i, code: String(221000 + i), name: 'مورد ' + i, type: 'liability', parent: 'suppliers', group: false });
  }
  save();
};
const VIS = 430; // المساحة الظاهرة فوق الكيبورد (الكيبورد ≈ 390px)

module.exports = [
  {
    name: 'dashboard resize frame queued before navigation cannot touch a replaced view',
    fn: async base => {
      const p=await page(base,{cloud:OWNER,init:fakeVV});
      try {
        await p.waitForSelector('#chart');
        await p.evaluate(()=>{
          const view=$('#view'), box=$('#chart',view), Native=window.ResizeObserver, nativeRAF=window.requestAnimationFrame;
          const nativeCancel=window.cancelAnimationFrame;
          let callback, frame, width=box.clientWidth;
          Object.defineProperty(box,'clientWidth',{configurable:true,get:()=>width});
          try {
            window.ResizeObserver=class {constructor(cb){callback=cb;} observe(){} disconnect(){}};
            window.requestAnimationFrame=cb=>{frame=cb;return 1;};
            window.cancelAnimationFrame=()=>{};
            dashChart(view,dashData());
            width+=10;callback();
            if(typeof frame!=='function') throw new Error('resize frame was not queued');
            // Replace the page content exactly as routing does, before the queued frame fires.
            view.innerHTML='<div id="qa-next">new view</div>';
            frame();
            if(!$('#qa-next',view)) throw new Error('stale callback changed the new view');
          } finally {
            window.ResizeObserver=Native;window.requestAnimationFrame=nativeRAF;window.cancelAnimationFrame=nativeCancel;
          }
        });
        assert.deepStrictEqual(p.errors,[]);
      } finally {await p.context().close();}
    }
  },
  {
    name: 'نافذة «اختر العميل»: الكيبورد طلع ← النافذة بتنطلع لأول المساحة الظاهرة وآخر خيار بالقائمة بيوصله التمرير فوق الكيبورد',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, init: fakeVV });
      await p.evaluate(seedParties, 40);
      await p.go('#/invoice/new?type=sale');
      await p.waitForSelector('#dlg[open] .pp-item');
      // بلا كيبورد: متوسّطة متل أول
      let d = await box(p, '#dlg');
      assert.ok(Math.abs((d.top + d.bottom) / 2 - H / 2) < 3, 'بلا كيبورد بتضل متوسّطة');
      assert.strictEqual(await p.evaluate(() => document.getElementById('dlg').hasAttribute('data-kb')), false);
      // الكيبورد طلع
      await keyboard(p, VIS); await p.waitForTimeout(100);
      d = await box(p, '#dlg');
      assert.ok(await p.evaluate(() => document.getElementById('dlg').hasAttribute('data-kb')));
      assert.ok(d.top >= 0 && d.top < 30, 'النافذة مرفوعة لأول المساحة الظاهرة (top=' + d.top + ')');
      assert.ok(d.bottom <= VIS + 0.5, 'كل النافذة فوق الكيبورد (bottom=' + d.bottom + ')');
      // القائمة بتتمرّر جوّا النافذة (مو النافذة كلها)
      const m = await p.evaluate(() => { const l = document.getElementById('ppList'); return { ch: l.clientHeight, sh: l.scrollHeight }; });
      assert.ok(m.sh > m.ch + 50, 'القائمة أطول من مكانها وبتتمرّر');
      assert.ok(await p.evaluate(() => { const l = document.getElementById('ppList'); return getComputedStyle(l).overflowY === 'auto'; }));
      // ننزل لآخر القائمة ← آخر خيار ظاهر بالكامل وفوق الكيبورد، وزر الإغلاق كمان
      await p.evaluate(() => { const l = document.getElementById('ppList'); l.scrollTop = l.scrollHeight; });
      const last = await p.evaluate(() => { const b = [...document.querySelectorAll('#ppList .pp-item')].filter(x => x.offsetParent).pop(), r = b.getBoundingClientRect(), l = document.getElementById('ppList').getBoundingClientRect(); return { txt: b.innerText, bottom: r.bottom, listBottom: l.bottom }; });
      assert.ok(last.bottom <= last.listBottom + 0.5 && last.bottom <= VIS, 'آخر خيار ضمن القائمة وفوق الكيبورد: ' + JSON.stringify(last));
      const ft = await box(p, '#dlg footer');
      assert.ok(ft.bottom <= VIS + 0.5 && ft.h > 20, 'زر الإغلاق ظاهر فوق الكيبورد');
      // البحث: بيرجع للأول وخانة البحث بتضل بمكانها (بلا قفز)
      const q0 = await box(p, '#ppQ');
      await p.fill('#ppQ', 'زبون'); await p.waitForTimeout(100);
      assert.strictEqual(await p.evaluate(() => document.getElementById('ppList').scrollTop), 0, 'بحث جديد ← من أول القائمة');
      assert.strictEqual((await box(p, '#ppQ')).top, q0.top, 'خانة البحث ما بتتحرّك وقت الكتابة');
      await p.fill('#ppQ', 'زبون 3'); await p.waitForTimeout(100);
      d = await box(p, '#dlg');
      assert.ok(d.top < 30 && d.bottom <= VIS, 'النتائج القليلة: النافذة قصيرة ومرفوعة');
      // الكيبورد سكّر ← رجعت متوسّطة وبلا قيود
      await keyboard(p, H); await p.waitForTimeout(100);
      d = await box(p, '#dlg');
      assert.strictEqual(await p.evaluate(() => document.getElementById('dlg').hasAttribute('data-kb')), false);
      assert.ok(Math.abs((d.top + d.bottom) / 2 - H / 2) < 3, 'رجعت متوسّطة بعد سكر الكيبورد');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'النافذة بتضل فوق الكيبورد مع تكبير الخط (A+) وبعد ما الصفحة تزحّطت (offsetTop)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, init: fakeVV });
      await p.evaluate(seedParties, 40);
      await p.evaluate(() => { document.documentElement.style.setProperty('--fz', 1.3); document.body.classList.add('fz'); });
      await p.go('#/invoice/new?type=sale');
      await p.waitForSelector('#dlg[open] .pp-item');
      await keyboard(p, VIS); await p.waitForTimeout(100);
      let d = await box(p, '#dlg');
      assert.ok(d.top >= 0 && d.top < 30 && d.bottom <= VIS + 0.5, 'مع التكبير: ' + JSON.stringify(d));
      assert.ok((await box(p, '#dlg footer')).bottom <= VIS + 0.5);
      // الموبايل زحّط المساحة الظاهرة لتحت 120px (متل بعض الأجهزة وقت الكيبورد)
      await keyboard(p, VIS, 120); await p.waitForTimeout(100);
      d = await box(p, '#dlg');
      assert.ok(d.top >= 120 && d.top < 150, 'النافذة بتتبع أول المساحة الظاهرة (top=' + d.top + ')');
      assert.ok(d.bottom <= 120 + VIS + 0.5, 'وفوق الكيبورد (bottom=' + d.bottom + ')');
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'باقي نوافذ البحث (اختيار الحساب بالسند، ما المقصود بـ…، قائمة الزباين) بتتعامل مع الكيبورد نفس المبدأ',
    fn: async base => {
      const p = await page(base, { cloud: OWNER, init: fakeVV });
      await p.evaluate(seedParties, 40);
      // سند قبض بلا حساب: نافذة «اختر الحساب»
      await p.go('#/voucher/new?type=receipt');
      await p.click('[data-act="pick"]');
      await p.waitForSelector('#dlg[open] .pp-item');
      await keyboard(p, VIS); await p.waitForTimeout(100);
      let d = await box(p, '#dlg');
      assert.ok(d.top < 30 && d.bottom <= VIS + 0.5, 'اختيار الحساب: ' + JSON.stringify(d));
      await p.evaluate(() => { const l = document.getElementById('ppList'); l.scrollTop = l.scrollHeight; });
      assert.ok((await p.evaluate(() => { const b = [...document.querySelectorAll('#ppList .pp-item')].pop().getBoundingClientRect(); return b.bottom; })) <= VIS);
      await p.evaluate(() => { document.getElementById('ppList').scrollTop = 80; });
      await p.fill('#ppQ', 'م'); await p.waitForTimeout(100);
      assert.strictEqual(await p.evaluate(() => document.getElementById('ppList').scrollTop), 0);
      await p.closeDlg(); await keyboard(p, H);
      // نافذة قائمة عامة (.pk-list — «ما المقصود بـ…») ونافذة فيها فورم طويل بلا قائمة
      await p.evaluate(() => modal('❓ ما المقصود؟', `<input class="search" id="pkQ" style="width:100%;margin-bottom:8px"><div id="pkL" class="pk-list">${Array.from({ length: 60 }, (_, i) => `<button type="button" class="pk-row">مادة ${i}</button>`).join('')}</div><p class="muted">اختر الصحيح</p>`));
      await keyboard(p, VIS); await p.waitForTimeout(100);
      d = await box(p, '#dlg');
      assert.ok(d.top < 30 && d.bottom <= VIS + 0.5, 'pk-list: ' + JSON.stringify(d));
      await p.evaluate(() => { const l = document.getElementById('pkL'); l.scrollTop = l.scrollHeight; });
      assert.ok((await p.evaluate(() => [...document.querySelectorAll('#pkL .pk-row')].pop().getBoundingClientRect().bottom)) <= VIS, 'آخر خيار بـ pk-list فوق الكيبورد');
      await p.closeDlg(); await keyboard(p, H);
      await p.evaluate(() => modal('فورم طويل', Array.from({ length: 30 }, (_, i) => `<label class="fld"><span>خانة ${i}</span><input name="f${i}"></label>`).join(''), { onSave: () => {} }));
      await keyboard(p, VIS); await p.waitForTimeout(100);
      d = await box(p, '#dlg');
      assert.ok(d.bottom <= VIS + 0.5, 'الفورم الطويل جوّا المساحة الظاهرة: ' + JSON.stringify(d));
      assert.ok((await box(p, '#dlg footer')).bottom <= VIS + 0.5, 'زر الحفظ ظاهر فوق الكيبورد');
      // الخانة الأخيرة بتنوصل بالتمرير داخل النافذة
      await p.evaluate(() => { const b = document.querySelector('#dlg .dlg-body'); b.scrollTop = b.scrollHeight; });
      assert.ok((await p.evaluate(() => document.querySelector('[name=f29]').getBoundingClientRect().bottom)) <= VIS, 'آخر خانة بتنوصل فوق الكيبورد');
      await p.closeDlg(); await keyboard(p, H);
      // قائمة الزباين المنسدلة بالفاتورة (مورد): ما بتنزل تحت الكيبورد
      await p.go('#/invoice/new?type=purchase');
      await p.click('.party-wrap .sx-in');
      await keyboard(p, VIS);
      // الموبايل بيطلّع الخانة المفتوحة لنص المساحة الظاهرة (مش تحت الكيبورد)
      await p.evaluate(() => { const r = document.querySelector('.party-wrap .sx-in').getBoundingClientRect(); scrollBy(0, r.top + r.height / 2 - 215); });
      await p.keyboard.type('مورد'); await p.waitForTimeout(200);
      const sx = await box(p, '.sx-list');
      assert.ok(sx.h > 100 && sx.bottom <= VIS + 0.5, 'القائمة المنسدلة فوق الكيبورد: ' + JSON.stringify(sx));
      assert.ok(await p.evaluate(() => { const l = document.querySelector('.sx-list'); return l.scrollHeight > l.clientHeight; }), 'وبتتمرّر');
      await p.evaluate(() => { document.querySelector('.sx-list').scrollTop = 200; });
      await p.keyboard.type(' 1'); await p.waitForTimeout(150);
      assert.strictEqual(await p.evaluate(() => document.querySelector('.sx-list').scrollTop), 0, 'بحث جديد ← من أول القائمة');
      await keyboard(p, H); await p.waitForTimeout(100);
      assert.ok((await box(p, '.sx-list')).h >= 0);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
