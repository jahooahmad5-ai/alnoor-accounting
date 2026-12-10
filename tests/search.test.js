'use strict';
// بحث الفاتورة: قائمة النتائج بترجع للأول مع كل بحث جديد، والكيبورد بيرجع للحروف بعد البحث بالأرقام
const assert = require('assert');
const { page, OWNER } = require('./helpers');

// 15 مادة اسمها «بسكوت ...» ← قائمة الاقتراحات أطول من المساحة المتاحة وبتتمرّر
const seed = () => {
  for (let i = 1; i <= 15; i++) db.items.push({ id: 'b' + i, code: String(i), name: 'بسكوت ' + i * 500, sellPrice: 100, buyPrice: 90, unit: 'قطعة' });
  save();
};
// بنسجّل كل تغيير على inputmode لخانة البحث (هيك بيرجع كيبورد الموبايل لتخطيط الحروف)
const watchInputMode = () => {
  const el = document.getElementById('scanIn'); window.__im = [];
  new MutationObserver(() => window.__im.push(el.getAttribute('inputmode'))).observe(el, { attributes: true, attributeFilter: ['inputmode'] });
};

module.exports = [
  {
    name: 'قائمة نتائج البحث: كل بحث جديد بيبلّش من أول القائمة (مش من مكان ما كنت نازل)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(seed);
      await p.go('#/invoice/new?type=purchase');
      await p.fill('#scanIn', 'بسكوت'); await p.waitForTimeout(300);
      assert.ok(await p.locator('#sugg .sg[data-i]').count() >= 15);
      // نزّلنا بالقائمة بإصبعنا
      await p.evaluate(() => { document.getElementById('sugg').scrollTop = 150; });
      assert.ok(await p.evaluate(() => document.getElementById('sugg').scrollTop) > 50, 'القائمة لازم تكون قابلة للتمرير');
      // حرف زيادة ← نفس النتائج تقريباً، بس لازم ترجع للأول
      await p.fill('#scanIn', 'بسكوت '); await p.waitForTimeout(200);
      assert.strictEqual(await p.evaluate(() => document.getElementById('sugg').scrollTop), 0, 'بحث جديد لازم يرجّع القائمة للأول');
      // وحتى لو كتبنا حرف بحرف
      await p.evaluate(() => { document.getElementById('sugg').scrollTop = 150; });
      await p.click('#scanIn'); await p.keyboard.type('ب'); await p.waitForTimeout(200);
      assert.strictEqual(await p.evaluate(() => document.getElementById('sugg').scrollTop), 0);
      // الأول بالقائمة هو أول نتيجة فعلاً
      assert.match(await p.evaluate(() => document.querySelector('#sugg .sg').innerText), /بسكوت/);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'بعد بحث بالأرقام واختيار المادة: الكيبورد بيرجع لتخطيط الحروف (inputmode بيتبدّل لحظة وبيرجع عادي)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(seed);
      await p.go('#/invoice/new?type=purchase');
      await p.evaluate(watchInputMode);
      // بحث بالأرقام ثم اختيار مادة
      await p.click('#scanIn'); await p.keyboard.type('25'); await p.waitForTimeout(250);
      assert.strictEqual(await p.locator('#sugg .sg[data-i]').count(), 1);
      assert.deepStrictEqual(await p.evaluate(() => window.__im), [], 'ما لازم يتبدّل شي قبل ما نخلّص البحث');
      await p.click('#sugg .sg[data-i="0"]'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await p.evaluate(() => window.__im), ['numeric', null]);
      assert.strictEqual(await p.evaluate(() => document.getElementById('scanIn').hasAttribute('inputmode')), false, 'بيرجع للوضع العادي');
      assert.match(await p.evaluate(() => document.getElementById('ln').innerText), /بسكوت 2500/);
      assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'scanIn', 'التركيز بيضل عالبحث');
      // فراغ بعد الأرقام ما بيغيّر شي (موجود بكيبورد الأرقام كمان)
      await p.evaluate(() => { window.__im = []; });
      await p.fill('#scanIn', ''); await p.keyboard.type('2500 '); await p.waitForTimeout(250);
      await p.click('#sugg .sg[data-i="0"]'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await p.evaluate(() => window.__im), ['numeric', null]);
      // بحث بالحروف بس ← ما بيتبدّل شي
      await p.evaluate(() => { window.__im = []; });
      await p.fill('#scanIn', ''); await p.keyboard.type('بسكوت'); await p.waitForTimeout(250);
      await p.click('#sugg .sg[data-i="0"]'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await p.evaluate(() => window.__im), [], 'بحث بالحروف بس ← ما في داعي');
      // آخر شي انكتب حرف (بعد أرقام) ← الكيبورد أصلاً حروف
      await p.fill('#scanIn', ''); await p.keyboard.type('2500 ب'); await p.waitForTimeout(250);
      await p.click('#sugg .sg[data-i="0"]'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await p.evaluate(() => window.__im), []);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'الكيبورد بيرجع للحروف كمان لما تخلّص بالإنتر (مادة وحدة بالاسم والرقم)',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(seed);
      await p.go('#/invoice/new?type=purchase');
      await p.evaluate(watchInputMode);
      await p.click('#scanIn'); await p.keyboard.type('بسكوت 3500'); await p.waitForTimeout(250);
      await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      assert.match(await p.evaluate(() => document.getElementById('ln').innerText), /بسكوت 3500/);
      assert.deepStrictEqual(await p.evaluate(() => window.__im), ['numeric', null]);
      assert.deepStrictEqual(p.errors, []);
    },
  },
  {
    name: 'البحث الذكي: مواد الزبون (يلي اشتراها قبل) بتطلع أول بعد حرفين، وكل زبون ألو مواده، و«زبون عام» بلا ترتيب خاص',
    fn: async base => {
      const p = await page(base, { cloud: OWNER });
      await p.evaluate(() => {
        ['بسكوت 1000', 'بسكوت 2500', 'بسكوت 3500', 'بسكوت 4000', 'بسكوت'].forEach((name, i) => db.items.push({ id: 'i' + i, code: String(i + 1), name, unit: 'قطعة', buyPrice: 90, sellPrice: 100, openQty: 100 }));
        db.accounts.push({ id: 'c1', code: '112001', name: 'أبو خالد', type: 'asset', parent: 'customers', group: false }, { id: 'c2', code: '112002', name: 'أبو سامر', type: 'asset', parent: 'customers', group: false });
        ensureWalkin();
        const sale = (no, party, items) => ({ id: 's' + no, type: 'sale', no, date: today(), pay: 'credit', party, cur: 'base', rate: '', lines: items.map(item => ({ item, qty: 1, price: 100 })), discount: 0, created: no });
        // أبو خالد: بسكوت 4000 تلات مرات (مرة بنفس الفاتورة مع 2500) — أبو سامر: بسكوت 3500 مرة
        db.invoices.push(sale(1, 'c1', ['i3']), sale(2, 'c1', ['i3', 'i1']), sale(3, 'c1', ['i3']), sale(4, 'c2', ['i2'])); save();
      });
      const names = () => p.evaluate(() => [...document.querySelectorAll('#sugg .sg[data-i]')].map(b => b.querySelector('b').innerText.trim()));
      const open = async party => {
        await p.go('#/invoices'); await p.go('#/invoice/new?type=sale'); await p.closePicker();
        await p.click('[data-act=more]');
        await p.selectOption('[name=party]', party); await p.dispatchEvent('[name=party]', 'change'); await p.click('[data-act=moreDone]');
        await p.click('#scanIn');
      };
      // أبو خالد: حرفين بس ← مواده أول (الأكتر شراءً أول)، وبعدها الباقي بترتيبه العادي
      await open('c1'); await p.keyboard.type('بس'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await names(), ['بسكوت 4000', 'بسكوت 2500', 'بسكوت', 'بسكوت 1000', 'بسكوت 3500']);
      assert.strictEqual(await p.locator('#sugg .sg.hist').count(), 2);
      assert.match(await p.evaluate(() => document.querySelector('#sugg .sg-hist').innerText), /اشتراها 3 مرات · آخر مرة اليوم/);
      assert.match(await p.evaluate(() => document.querySelectorAll('#sugg .sg-hist')[1].innerText), /اشتراها مرة وحدة/);
      // المطابقة التامة بتضل أول حتى لو في مواد للزبون
      await p.fill('#scanIn', 'بسكوت'); await p.waitForTimeout(250);
      assert.strictEqual((await names())[0], 'بسكوت');
      // أبو سامر: مادته هي يلي بتطلع أول
      await open('c2'); await p.keyboard.type('بس'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await names(), ['بسكوت 3500', 'بسكوت', 'بسكوت 1000', 'بسكوت 2500', 'بسكوت 4000']);
      // زبون عام: بلا ترتيب خاص ولا علامات
      await open('walkin'); await p.keyboard.type('بس'); await p.waitForTimeout(300);
      assert.deepStrictEqual(await names(), ['بسكوت', 'بسكوت 1000', 'بسكوت 2500', 'بسكوت 3500', 'بسكوت 4000']);
      assert.strictEqual(await p.locator('#sugg .sg-hist').count(), 0);
      assert.deepStrictEqual(p.errors, []);
    },
  },
];
