'use strict';
// أدوات مشتركة للفحوصات: سيرفر صغير للبرنامج، متصفح، وسحابة وهمية (بدل Supabase)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { MOCK_ORIGINS, testCloudSource, testConfigSource, versionedMock } = require('./qa-mock');

const ROOT = path.join(__dirname, '..');
const {makeFixture,serveFixture}=require('./release-fixture');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve() {
  return new Promise(res => {
    makeFixture();
    const srv = http.createServer(serveFixture);
    srv.listen(0, '127.0.0.1', () => res({ srv, url: `http://127.0.0.1:${srv.address().port}/index.html` }));
  });
}

const OWNER = { session: { access_token: 'o', refresh_token: 'r', expires_at: Date.now() + 1e10, email: 'boss@test', uid: 'u-owner' }, company: 'c1', companyName: 'شركة الاختبار', owner: true, dirty: {}, fullPush1: 1 };
const REP = { session: { access_token: 'p', refresh_token: 'r', expires_at: Date.now() + 1e10, email: 'pos-x@pos.daftar.app', uid: 'u-rep' }, company: 'c1', companyName: 'شركة الاختبار', owner: false, dirty: {}, fullPull1: 1, posReq: { company: 'c1', name: 'محمد' } };

// سحابة وهمية: بتسجّل يلي انرفع، وبتجاوب على الدوال يلي بيطلبها البرنامج
function fakeCloud(opts = {}) {
  const cloud = { pushed: [], backups: [], counter: 0, rejects: opts.rejects || [], rejSent: [], rejDeleted: [], companies: opts.companies || [{ id: 'c1', name: 'شركة الاختبار', owner: 'u-owner' }], requests: opts.requests || [], collector: opts.collector || null, collApproved: [], collWrites: [], records: opts.records || null };
  const versions=versionedMock(cloud.records||[]);
  cloud.handler = route => {
    const q = route.request(), u = q.url(), m = q.method();
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: typeof b === 'string' ? b : JSON.stringify(b) });
    if(!MOCK_ORIGINS.includes(new URL(u).origin)) return route.abort('blockedbyclient');
    if(u.includes('/rpc/save_records_if_current') && m==='POST') {
      if(opts.failPush) return json({message:'boom'},500);
      const b=JSON.parse(q.postData()||'{}'), result=versions.save(b.p_company,b.p_records,opts.denyIds||[]);
      if(result.body.status==='saved') (b.p_records||[]).forEach(x=>cloud.pushed.push({company_id:b.p_company,...x}));
      return json(result.body,result.statusCode);
    }
    if (u.includes('/rpc/take_no')) { const b = JSON.parse(q.postData() || '{}'); cloud.counter = Math.max(cloud.counter, Number(b.p_min) || 0) + 1; return json(String(cloud.counter)); }
    if (u.includes('/rpc/approve_pos') || u.includes('/rpc/revoke_pos')) return json('"ok"');
    // الاشتراكات: opts.admin = صاحب البرنامج، cloud.companies[].paid_until
    if (u.includes('/rpc/is_app_admin')) return json(opts.admin ? 'true' : 'false');
    if (u.includes('/rpc/admin_companies')) return json(cloud.companies.map(c => ({ email: 'boss@test', recs: 5, created_at: '2026-01-01T00:00:00Z', last_at: null, paid_until: null, ...c })));
    if (u.includes('/rpc/admin_set_until')) { const b = JSON.parse(q.postData() || '{}'); const c = cloud.companies.find(x => x.id === b.p_company); if (c) c.paid_until = b.p_until; (cloud.adminSets = cloud.adminSets || []).push(b); return json('"ok"'); }
    if (u.includes('/rpc/approve_collector')) { cloud.collApproved.push(JSON.parse(q.postData() || '{}')); return json('"ok"'); }
    // محصّل الديون: opts.collector = { name, accounts } (يلي بيرجع لموبايل المحصّل)
    if (u.includes('/rest/v1/collectors')) {
      if (m === 'GET') return json(cloud.collector ? [cloud.collector] : []);
      cloud.collWrites.push({ m, body: q.postData() }); return json('', m === 'DELETE' ? 204 : 201);
    }
    if (u.includes('/auth/v1/signup')) return json({ access_token: 'new', refresh_token: 'r', expires_in: 3600, user: { id: 'u-new', email: 'pos-new@pos.daftar.app' } });
    if (u.includes('/auth/v1/token')) return json({ access_token: 'tok', refresh_token: 'r', expires_in: 3600, user: { id: opts.loginUid || 'u-owner', email: 'boss@test' } });
    if (u.includes('/rest/v1/pos_requests')) {
      if(m!=='GET')return json('',201);
      // Existing fixtures without explicit activation requests represent an approved representative.
      if(u.includes('approved=eq.true') && u.includes('user_id=eq.u-rep') && !opts.requests)
        return json([{user_id:'u-rep',approved:true,name:'محمد'}]);
      return json(cloud.requests);
    }
    if (u.includes('/rest/v1/companies')) {
      if (m !== 'GET') return json('', 201);
      const id = (u.match(/id=eq\.([^&]+)/) || [])[1], ow = (u.match(/owner=eq\.([^&]+)/) || [])[1];
      return json(cloud.companies.filter(c => (!id || c.id === decodeURIComponent(id)) && (!ow || c.owner === ow)));
    }
    if (u.includes('/rest/v1/backups')) {
      if (opts.noBackups) return json({ message: 'Could not find the table public.backups' }, 404);
      const day = decodeURIComponent((u.match(/day=eq\.([^&]+)/) || [])[1] || ''), lt = decodeURIComponent((u.match(/day=lt\.([^&]+)/) || [])[1] || '');
      if (m === 'POST') {
        const b = JSON.parse(q.postData() || '{}'), i = cloud.backups.findIndex(x => x.day === b.day);
        if (i < 0) cloud.backups.push({ ...b, created_at: new Date().toISOString() });
        else if (/merge-duplicates/.test(q.headers().prefer || '')) cloud.backups[i] = { ...b, created_at: new Date().toISOString() };
        return json('', 201);
      }
      if (m === 'DELETE') { cloud.backups = cloud.backups.filter(x => !(lt && x.day < lt)); return json('', 204); }
      return json(cloud.backups.filter(x => !day || x.day === day).sort((a, b) => (a.day < b.day ? 1 : -1)));
    }
    if (u.includes('/rest/v1/rejected_edits')) {
      if (opts.noRejects) return json({ message: 'Could not find the table public.rejected_edits' }, 404);
      if (m === 'POST') { JSON.parse(q.postData() || '[]').forEach(x => cloud.rejSent.push(x)); return json('', 201); }
      if (m === 'DELETE') { const ids = ((decodeURIComponent(u).match(/id=in\.\(([^)]*)\)/) || [])[1] || '').split(',').map(Number); cloud.rejDeleted.push(...ids); cloud.rejects = cloud.rejects.filter(r => !ids.includes(r.id)); return json('', 204); }
      return json(cloud.rejects.slice().sort((a, b) => b.id - a.id));
    }
    if (u.includes('/rest/v1/records') && m === 'POST') {
      if (opts.failPush) return json({ message: 'boom' }, 500);
      const rows = JSON.parse(q.postData() || '[]');
      // denyIds: السيرفر بيرفض هالسجلات (متل لما المندوب يعدّل فاتورة عدّلها المدير قبله)
      if (opts.denyIds && rows.some(x => opts.denyIds.includes(x.id))) return json({ message: 'new row violates row-level security policy (USING expression) for table "records"' }, 403);
      rows.forEach(x => {cloud.pushed.push(x);versions.put(x);}); return json('', 201);
    }
    if (u.includes('/rest/v1/records') && m === 'GET' && /updated_by=eq\./.test(u)) return json(opts.repSeen ? [{ updated_at: opts.repSeen }] : []);
    // opts.records: السجلات يلي بيرجّعها السيرفر بالتنزيل (بس بالتنزيل الكامل — بلا updated_at=gt)
    if (cloud.records && u.includes('/rest/v1/records') && m === 'GET' && !/updated_at=gt/.test(u)) return json(cloud.records.map((r, i) => ({ deleted: false, updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), ...r })));
    return json([]);
  };
  return cloud;
}

let browser = null;
async function getBrowser() {
  if (!browser) browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH}:{}),
    // Fail closed on any unmocked external DNS request, even if a test removes a route.
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']
  });
  return browser;
}
// صفحة جديدة (موبايل نضيف) — state: { cloud: OWNER|REP|null, ls: {مفتاح: قيمة}, cloudOpts }
async function page(base, state = {}) {
  const b = await getBrowser();
  const ctx = await b.newContext({ viewport: { width: 390, height: 820 }, ...(state.device || {}) });
  await ctx.addInitScript(([c, ls]) => {
    if (sessionStorage.getItem('__init')) return; sessionStorage.setItem('__init', '1');
    if (c) localStorage.setItem('daftar-cloud-v1', JSON.stringify(c));
    for (const k in ls) localStorage.setItem(k, ls[k]);
  }, [state.cloud === undefined ? OWNER : state.cloud, state.ls || {}]);
  // state.init: سكربت بينشغّل قبل سكربتات البرنامج (مثلاً كيبورد وهمي بيصغّر visualViewport)
  if (state.init) await ctx.addInitScript(state.init);
  // Page-specific mock routes take precedence. All other external requests are blocked.
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    return u.hostname==='127.0.0.1'&&u.protocol==='http:'?r.continue():r.abort('blockedbyclient');
  });
  const p = await ctx.newPage();
  // CPU_SLOW=4 ← محاكاة جهاز أبطأ (متل موبايل ضعيف أو سيرفر GitHub)
  if (process.env.CPU_SLOW) { const c = await ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPU_SLOW }); }
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  p.on('dialog', d => (state.dialog === 'dismiss' ? d.dismiss() : d.accept()));
  const cloud = fakeCloud(state.cloudOpts);
  await p.route(/supabase\.co/, cloud.handler);
  p.cloud = cloud;
  await p.goto(base + (state.hash || '#/'));
  await p.waitForFunction(() => window.Cloud && typeof route === 'function', null, { timeout: 15000 });
  // Many security/storage tests intentionally BLOCK service workers so that
  // their fake API routes remain deterministic. Never wait for a controller
  // that Playwright has explicitly forbidden. Offline tests still require it.
  if(state.device?.serviceWorkers!=='block'){
    try{
      await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
    }catch(e){
      const diag=await p.evaluate(async()=>{
        const regs=await navigator.serviceWorker.getRegistrations();
        return {controlled:!!navigator.serviceWorker.controller,
          workers:regs.map(r=>({installing:r.installing?.state||null,waiting:r.waiting?.state||null,active:r.active?.state||null})),
          cacheNames:await caches.keys()};
      }).catch(()=>({unavailable:true}));
      await ctx.close();
      throw Error('Expected verified release controller; '+JSON.stringify(diag),{cause:e});
    }
  }
  await p.waitForTimeout(400);
  p.text = async sel => (await p.locator(sel || '#view').innerText()).replace(/\s+/g, ' ');
  p.go = async h => { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(350); };
  p.closeDlg = () => p.evaluate(() => { const d = document.getElementById('dlg'); if (d.open) d.close(); });
  // فاتورة مبيع جديدة بلا زبون: نافذة «اختار العميل» بتطلع لحالها بعد شوي — منستناها ومنسكّرها
  p.closePicker = async () => { await p.waitForFunction(() => document.getElementById('dlg').open, null, { timeout: 15000 }); await p.closeDlg(); };
  // كأن البرنامج رجع حمّل وهو على الفاتورة (هي الحالة الوحيدة يلي المسودة بترجع فيها)
  p.asReload = () => p.evaluate(() => { booted = false; });
  return p;
}
async function close() { if (browser) await browser.close(); browser = null; }

module.exports = { serve, page, close, OWNER, REP, ROOT };
