'use strict';
// المزامنة — أجهزة نقطة البيع ومحصّلو الديون (جزء من Cloud، القلب بـ cloud/sync.js)
Object.assign(Cloud, (() => {
  const I = Cloud._in, { st, http, saveSt, configured, linked, setSession, openCompany } = I;

  /* ---------- نقطة البيع: طلب تفعيل من موبايل المندوب، والمدير بيفعّل من موبايله ---------- */
  const noTable = e => /pos_requests|approve_pos|revoke_pos|Could not find/i.test(e.message) ? new Error('يجب تحديث قاعدة البيانات: شغّل ملف supabase.sql من جديد في Supabase ← SQL Editor') : e;
  const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
  // موبايل المندوب: حساب لحاله (بلا إيميل ولا كلمة سر) + طلب تفعيل للشركة
  async function posJoin(company, name) {
    if (!configured()) throw new Error('رابط السحابة غير مضبوط في config.js');
    if (st.session && st.owner && st.company) throw new Error('هذا الجهاز مسجّل بحساب المدير');
    if (!st.session) {
      const j = await http('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email: `pos-${rnd(10)}@pos.daftar.app`, password: rnd(24) }) }, false);
      if (!j || !j.access_token) throw new Error('السيرفر يطلب تأكيد الإيميل — على المدير إيقاف «Confirm email» من Supabase ← Authentication ← Sign In / Providers ← Email');
      setSession(j);
    }
    st.posReq = { company, name }; saveSt();
    try {
      await http('/rest/v1/pos_requests?on_conflict=company_id,user_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ company_id: company, name }) });
    } catch (e) { throw noTable(e); }
  }
  // موبايل المندوب: تفعّل؟ إذا إيه منفتح الشركة
  async function posCheck() {
    if (!st.posReq || !st.session) return 'none';
    const list = await http('/rest/v1/companies?select=id,name,owner&id=eq.' + encodeURIComponent(st.posReq.company));
    if (list && list.length) { await openCompany(list[0]); return 'ok'; }
    const r = await http('/rest/v1/pos_requests?select=approved&company_id=eq.' + encodeURIComponent(st.posReq.company)).catch(e => { throw noTable(e); });
    return r && r.length ? 'wait' : 'rejected'; // ما في طلب = المدير رفضه أو وقّفه
  }
  // موبايل المدير: الطلبات والموبايلات المفعّلة
  async function posList() {
    if (!linked() || !st.owner) return [];
    try { return await http('/rest/v1/pos_requests?select=user_id,name,approved,created_at&order=created_at&company_id=eq.' + st.company) || []; }
    catch (e) { throw noTable(e); }
  }
  const posApprove = uid => http('/rest/v1/rpc/approve_pos', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_user: uid }) }).catch(e => { throw noTable(e); });
  // محصّل الديون (من موبايل المدير): تفعيل مع قائمة زباين، تعديل القائمة، أو يرجع مندوب عادي
  const noColl = e => (e.status === 404 || /collectors|approve_collector|Could not find|جداول قاعدة البيانات/i.test(e.message) ? new Error('يجب تحديث قاعدة البيانات: شغّل ملف supabase.sql من جديد في Supabase ← SQL Editor') : e);
  const collApprove = (uid, accounts) => http('/rest/v1/rpc/approve_collector', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_user: uid, p_accounts: accounts }) }).catch(e => { throw noColl(e); });
  async function collList() {
    if (!linked() || !st.owner) return [];
    try { return await http('/rest/v1/collectors?select=user_id,name,accounts&company_id=eq.' + st.company) || []; } catch (e) { return []; }
  }
  const collSet = (uid, name, accounts) => http('/rest/v1/collectors?on_conflict=company_id,user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ company_id: st.company, user_id: uid, name, accounts }) }).catch(e => { throw noColl(e); });
  const collUnset = uid => http('/rest/v1/collectors?company_id=eq.' + st.company + '&user_id=eq.' + encodeURIComponent(uid), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(e => { throw noColl(e); });
  const posRevoke = uid => http('/rest/v1/rpc/revoke_pos', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_user: uid }) }).catch(e => { throw noTable(e); });
  // شريط فوق بموبايل المدير: «في موبايل بدو يفتح نقطة البيع»
  let reqBusy = false;
  async function posNotify() {
    if (reqBusy || !linked() || !st.owner) return;
    reqBusy = true;
    let list = []; try { list = (await posList()).filter(r => !r.approved); } catch (e) { /* الجدول لسا ما انعمل */ }
    reqBusy = false;
    let bar = document.getElementById('posReqBar');
    if (!list.length) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'posReqBar'; document.body.appendChild(bar); }
    const r = list[0];
    bar.innerHTML = `<b>📲 جهاز «${esc(r.name || 'مندوب')}» يطلب فتح نقطة البيع</b>${list.length > 1 ? ` <small>(+${list.length - 1})</small>` : ''}<div><button class="btn pri" data-a="ok">✓ تفعيل</button><button class="btn" data-a="coll">💰 كمحصّل ديون</button><button class="btn red" data-a="no">✕ رفض</button></div>`;
    bar.onclick = async e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'coll') { if (typeof collPick === 'function') collPick(r, null, () => { if (/^#\/settings/.test(location.hash)) route(); }); return; }
      a.disabled = true;
      try {
        if (a.dataset.a === 'ok') { await posApprove(r.user_id); if (typeof ensureRepBox === 'function') ensureRepBox(r.name); toast('✓ تم تفعيل نقطة البيع على جهاز ' + (r.name || 'المندوب')); }
        else { await posRevoke(r.user_id); toast('تم رفض الطلب'); }
      } catch (err) { toast(err.message, 1); }
      bar.remove(); posNotify(); if (/^#\/settings/.test(location.hash)) route();
    };
  }
  I.plug({ posJoin, posList, posNotify });
  return { posJoin, posCheck, posList, posApprove, posRevoke, posNotify, collApprove, collList, collSet, collUnset };
})());
