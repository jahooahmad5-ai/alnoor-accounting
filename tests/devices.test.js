'use strict';
// جهازين للمدير (موبايل وكمبيوتر) على نفس السحابة: آخر جهاز بيرفع ما بيمحي تعديل التاني بصمت، والمحذوف ما بيرجع
const assert = require('assert');
const { page, OWNER } = require('./helpers');

// سحابة مشتركة بين الأجهزة (سجلات + «تعديلات ما انقبلت») — الباقي على السحابة الوهمية العادية
function sharedCloud() {
  const S = { rows: new Map(), clock: Date.UTC(2026, 11, 18, 7, 0, 0), rej: [], rejId: 0 };
  const now = () => new Date(S.clock += 1000).toISOString();
  const list = (u, key) => { const m = decodeURIComponent(u).match(new RegExp(key + '=in\\.\\(([^)]*)\\)')); return m ? m[1].split(',') : null; };
  // جهاز «بلا نت»: الطلبات بتفشل هون كمان (السحابة الوهمية بترد حتى لو الصفحة offline — مزامنة كانت شغّالة قبل ما ينقطع النت كانت ترفع)
  S.handler = (fallback, isOff) => route => {
    if (isOff && isOff()) return route.abort('internetdisconnected');
    const q = route.request(), u = q.url(), m = q.method();
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: typeof b === 'string' ? b : JSON.stringify(b) });
    if (u.includes('/rest/v1/records')) {
      if (m === 'POST') {
        for (const r of JSON.parse(q.postData() || '[]')) S.rows.set(r.kind + '/' + r.id, { kind: r.kind, id: r.id, data: r.data, deleted: !!r.deleted, updated_at: now() });
        return json('', 201);
      }
      if (/updated_by=eq\./.test(u)) return json([]);
      const gt = decodeURIComponent((u.match(/updated_at=gt\.([^&]+)/) || [])[1] || ''), kind = (u.match(/kind=eq\.([^&]+)/) || [])[1];
      const kinds = list(u, 'kind'), ids = list(u, 'id'), lim = +((u.match(/limit=(\d+)/) || [])[1] || 1e9);
      const out = [...S.rows.values()].filter(r => (!gt || r.updated_at > gt) && (!kind || r.kind === kind) && (!kinds || kinds.includes(r.kind)) && (!ids || ids.includes(r.id)))
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at)).slice(0, lim);
      return json(out);
    }
    if (u.includes('/rest/v1/rejected_edits')) {
      if (m === 'POST') { JSON.parse(q.postData() || '[]').forEach(x => S.rej.push({ ...x, id: ++S.rejId, created_at: new Date().toISOString() })); return json('', 201); }
      if (m === 'DELETE') { const del = (list(u, 'id') || []).map(Number); S.rej = S.rej.filter(r => !del.includes(r.id)); return json('', 204); }
      return json(S.rej.slice().sort((a, b) => b.id - a.id));
    }
    return fallback(route);
  };
  return S;
}
const device = async (base, S) => {
  const p = await page(base, { cloud: { ...OWNER } });
  await p.unroute(/supabase\.co/); await p.route(/supabase\.co/, S.handler(p.cloud.handler, () => p.__off));
  await p.evaluate(() => { const t = toast; window.__toasts = []; toast = (m, x) => { __toasts.push(m); t(m, x); }; });
  return p;
};
// مزامنة كاملة: منستنى أي مزامنة شغّالة (مثلاً يلي بتبلّش لحالها لما يرجع النت) وبعدين وحدة يدوية
const idle = p => p.waitForFunction(() => !Cloud.info().busy, null, { timeout: 15000 });
const sync = async p => { await idle(p); await p.evaluate(() => Cloud.sync(true)); await idle(p); };
const offline = async (p, on) => { p.__off = on; await p.context().setOffline(on); };
const setup = async (A, B) => {
  await A.evaluate(() => {
    db.accounts.push({ id: 'c1', code: '112001', name: 'زبون', type: 'asset', parent: 'customers', group: false });
    db.items.push({ id: 'it1', code: '1', name: 'سكر', sellPrice: 1000, buyPrice: 850, openQty: 500 });
    db.invoices.push({ id: 'x1', type: 'sale', no: 1, date: today(), pay: 'credit', cashAcc: '', party: 'c1', cur: 'base', rate: '', lines: [{ item: 'it1', qty: 10, price: 1000 }], discount: 0, addition: 0, created: 1 });
    save();
  });
  await sync(A); await sync(B);
  assert.strictEqual(await B.evaluate(() => partyBal(acc('c1'))), 10000);
};
const inv = p => p.evaluate(() => { const i = db.invoices.find(x => x.id === 'x1'); return i ? { qty: i.lines[0].qty, discount: i.discount, bal: partyBal(acc('c1')) } : null; });

module.exports = [
  {
    name: 'تعديلين على نفس الفاتورة من جهازين: نسخة السحابة الأحدث بتضل، وتعديل الجهاز التاني بيروح لقائمة «تعديلات لم تُقبل» — واعتماده بيرجّعه',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      await offline(B, true);
      await B.evaluate(() => { db.invoices.find(x => x.id === 'x1').lines[0].qty = 12; save(); });
      await A.evaluate(() => { db.invoices.find(x => x.id === 'x1').discount = 1000; save(); });
      await sync(A);
      await offline(B, false); await sync(B); await sync(A);
      assert.deepStrictEqual(await inv(B), { qty: 10, discount: 1000, bal: 9000 }, 'الموبايل أخد نسخة الكمبيوتر (ما كتب فوقها)');
      assert.deepStrictEqual(await inv(A), { qty: 10, discount: 1000, bal: 9000 });
      assert.strictEqual(S.rows.get('invoices/x1').data.discount, 1000, 'حسم الكمبيوتر ما ضاع');
      assert.deepStrictEqual(S.rej.map(r => [r.rec_id, r.rep, r.data.lines[0].qty]), [['x1', '⇄ جهازك الآخر', 12]], 'تعديل الموبايل محفوظ للمراجعة');
      assert.ok((await B.evaluate(() => __toasts)).some(m => /تعدّل أو انحذف من جهاز آخر/.test(m)));
      // المدير بيراجع من الكمبيوتر وبيعتمد تعديل الموبايل
      await A.evaluate(() => Cloud.rejFetch());
      await A.go('#/rejects');
      assert.match(await A.text(), /جهازك الآخر/);
      await A.click('[data-act=ok]'); await A.waitForTimeout(400);
      await sync(A); await sync(B);
      assert.deepStrictEqual(await inv(A), { qty: 12, discount: 0, bal: 12000 });
      assert.deepStrictEqual(await inv(B), { qty: 12, discount: 0, bal: 12000 });
      assert.deepStrictEqual(A.errors, []); assert.deepStrictEqual(B.errors, []);
    },
  },
  {
    name: 'فاتورة انحذفت من الكمبيوتر وكان الموبايل معدّلها بلا نت: بتضل محذوفة (ما بترجع)، وتعديل الموبايل للمراجعة',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      await offline(B, true);
      await B.evaluate(() => { db.invoices.find(x => x.id === 'x1').note = 'تعديل بسيط'; save(); });
      await A.evaluate(() => { db.invoices = db.invoices.filter(x => x.id !== 'x1'); save(); });
      await sync(A);
      await offline(B, false); await sync(B); await sync(A);
      assert.strictEqual(S.rows.get('invoices/x1').deleted, true, 'السحابة: محذوفة');
      assert.strictEqual(await inv(A), null); assert.strictEqual(await inv(B), null);
      assert.deepStrictEqual(S.rej.map(r => [r.rec_id, r.data && r.data.note]), [['x1', 'تعديل بسيط']]);
    },
  },
  {
    name: 'الموبايل حذف فاتورة بلا نت والكمبيوتر كان معدّلها: الحذف ما بيمحي التعديل — الفاتورة بترجع والحذف للمراجعة',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      await offline(B, true);
      await B.evaluate(() => { db.invoices = db.invoices.filter(x => x.id !== 'x1'); save(); });
      await A.evaluate(() => { db.invoices.find(x => x.id === 'x1').discount = 500; save(); });
      await sync(A);
      await offline(B, false); await sync(B);
      assert.deepStrictEqual(await inv(B), { qty: 10, discount: 500, bal: 9500 });
      assert.strictEqual(S.rows.get('invoices/x1').deleted, false);
      assert.deepStrictEqual(S.rej.map(r => [r.rec_id, r.data]), [['x1', null]], 'الحذف بانتظار قرار المدير');
    },
  },
  {
    name: 'بلا تعارض ما في شي بيتغيّر: تعديلين ورا بعض من نفس الجهاز (حتى والتنزيل مأجّل) بيرتفعوا عادي',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      await A.go('#/invoice/x1'); // جوّا الفاتورة: التنزيل بيتأجّل
      for (const q of [11, 13]) {
        await A.evaluate(q => { db.invoices.find(x => x.id === 'x1').lines[0].qty = q; save(); }, q);
        await sync(A);
      }
      await A.evaluate(() => { leaveGuard = null; }); await A.go('#/invoices'); await sync(A); await sync(B);
      assert.strictEqual(S.rows.get('invoices/x1').data.lines[0].qty, 13);
      assert.deepStrictEqual(await inv(B), { qty: 13, discount: 0, bal: 13000 });
      assert.deepStrictEqual(S.rej, [], 'ولا تعديل للمراجعة');
    },
  },
  {
    name: 'الرجوع لنسخة احتياطية: نسختنا هي الصح (حتى الفاتورة يلي انحذفت من جهاز تاني بترجع)',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      const backup = await B.evaluate(() => JSON.stringify(db));
      await A.evaluate(() => { db.invoices = db.invoices.filter(x => x.id !== 'x1'); save(); });
      await sync(A); await sync(B);
      assert.strictEqual(await inv(B), null);
      await B.evaluate(x => { const d = JSON.parse(x), sd = seed(); db = { ...sd, ...d, settings: { ...sd.settings, ...d.settings } }; save(); Cloud.trustLocal(); }, backup);
      await sync(B); await sync(A);
      assert.strictEqual(S.rows.get('invoices/x1').deleted, false);
      assert.deepStrictEqual(await inv(A), { qty: 10, discount: 0, bal: 10000 });
      assert.deepStrictEqual(S.rej, []);
    },
  },
  {
    name: 'بيانات من قبل هالتحديث (بلا نسخ محفوظة): أول مزامنة بتسجّلها، والفحص بيشتغل عليها',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      // كأن الموبايل جاي من نسخة قديمة: ولا نسخة محفوظة
      await B.evaluate(() => { const s = JSON.parse(localStorage.getItem('daftar-cloud-v1')); s.seen = {}; s.seenInit = 0; localStorage.setItem('daftar-cloud-v1', JSON.stringify(s)); });
      await B.reload(); await B.waitForFunction(() => window.Cloud && typeof route === 'function');
      await B.evaluate(() => { const t = toast; window.__toasts = []; toast = (m, x) => { __toasts.push(m); t(m, x); }; });
      await sync(B);
      assert.ok(await B.evaluate(() => JSON.parse(localStorage.getItem('daftar-cloud-v1')).seen['invoices/x1']), 'انسجّلت');
      await offline(B, true);
      await B.evaluate(() => { db.invoices.find(x => x.id === 'x1').lines[0].qty = 12; save(); });
      await A.evaluate(() => { db.invoices.find(x => x.id === 'x1').discount = 1000; save(); });
      await sync(A);
      await offline(B, false); await sync(B);
      assert.strictEqual(S.rows.get('invoices/x1').data.discount, 1000);
      assert.strictEqual(S.rej.length, 1);
    },
  },
  {
    name: 'التعارض بفاتورة مفتوحة هلق للتعديل: ما بتتغيّر من تحت إيدك ولا بترتفع — بينحل أول ما تطلع منها',
    fn: async base => {
      const S = sharedCloud(), A = await device(base, S), B = await device(base, S);
      await setup(A, B);
      await offline(B, true);
      await B.evaluate(() => { db.invoices.find(x => x.id === 'x1').lines[0].qty = 12; save(); });
      await A.evaluate(() => { db.invoices.find(x => x.id === 'x1').discount = 1000; save(); });
      await sync(A);
      await B.go('#/invoice/x1');
      await offline(B, false); await sync(B);
      assert.deepStrictEqual(await inv(B), { qty: 12, discount: 0, bal: 12000 }, 'ما تغيّرت وهي مفتوحة');
      assert.strictEqual(S.rows.get('invoices/x1').data.discount, 1000, 'وما انكتب فوق السحابة');
      assert.deepStrictEqual(S.rej, []);
      await B.evaluate(() => { leaveGuard = null; }); await B.go('#/invoices'); await sync(B);
      assert.deepStrictEqual(await inv(B), { qty: 10, discount: 1000, bal: 9000 });
      assert.strictEqual(S.rej.length, 1);
    },
  },
];
