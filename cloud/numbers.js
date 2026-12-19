'use strict';
// المزامنة — حجز أرقام الفواتير والسندات من السيرفر وتصليح المكرّر (جزء من Cloud، القلب بـ cloud/sync.js)
Object.assign(Cloud, (() => {
  const I = Cloud._in, { st, http, saveSt, linked } = I;

  /* ---------- الترقيم: كل جهاز بيحجز الرقم الجاي من السيرفر سلفاً — ما بيتكرر رقم بين جهازين ---------- */
  st.res = st.res || {};
  const resBusy = {};
  async function reserve(key) {
    if (!key || !linked() || st.res[key] || resBusy[key] || !navigator.onLine) return;
    resBusy[key] = 1;
    try {
      const n = await http('/rest/v1/rpc/take_no', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_key: key, p_min: num(db.seq[key]) }) });
      if (num(n) > 0) { st.res[key] = num(n); saveSt(); }
    } catch (e) { /* الدالة لسا ما انعملت بالسيرفر، أو ما في نت — منرجع للترقيم المحلي */ }
    resBusy[key] = 0;
  }
  // الرقم المحجوز (إذا في) — وبعدها منحجز يلي بعده بالخلفية
  function take(key) {
    const n = st.res[key]; if (!n) return 0;
    delete st.res[key]; saveSt(); setTimeout(() => reserve(key), 300);
    return n;
  }
  const seqKey = (d, kind) => (kind === 'entries' ? 'entry' : d.type + (d.rep ? '@' + d.rep : ''));
  // رقم انعمل بلا نت (محلي) وطلع مكرر مع جهاز تاني: منعطيه رقم جديد من السيرفر
  async function fixDupNumbers() {
    if (!linked()) return;
    const fixed = [];
    for (const kind of ['invoices', 'vouchers', 'entries']) {
      const groups = {};
      for (const d of db[kind]) { if (d.no == null || d.no === '') continue; const k = seqKey(d, kind) + '#' + d.no; (groups[k] = groups[k] || []).push(d); }
      for (const k in groups) {
        const g = groups[k]; if (g.length < 2) continue;
        const byAge = (a, b) => num(a.created) - num(b.created) || String(a.id).localeCompare(String(b.id));
        const server = g.filter(d => !d.nl).sort(byAge), local = g.filter(d => d.nl).sort(byAge);
        // منخلّي واحد (الأقدم يلي رقمه من السيرفر، وإلا الأقدم من المحليين) ومنغيّر رقم الباقي المحليين.
        // وأرقام مكررة بلا علامة (نسخ قديمة، أو جلسة كانت منتهية): موبايل المدير بيصلّحها كمان، وبيحفظ الرقم القديم
        const keep = server[0] || local[0];
        for (const d of g) {
          if (d === keep || (!d.nl && !st.owner)) continue;
          let n = 0;
          const sk = seqKey(d, kind);
          try { n = num(await http('/rest/v1/rpc/take_no', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_key: sk, p_min: num(db.seq[sk]) }) })); } catch (e) { /* */ }
          if (!n) continue;
          const old = d.no; if (!d.nl && !d.prevNo) d.prevNo = old; d.no = n; delete d.nl; db.seq[sk] = Math.max(num(db.seq[sk]), n);
          fixed.push(`${kind === 'invoices' ? 'فاتورة' : kind === 'vouchers' ? 'سند' : 'قيد'} ${old} ← ${n}`);
        }
      }
    }
    if (fixed.length) { save(); toast('🔢 تم تغيير رقم مكرر: ' + fixed.join('، '), 1); }
    return fixed.length;
  }
  I.plug({ fixDupNumbers });
  return { reserve, take };
})());
