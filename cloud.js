'use strict';
/* =====================================================================
   المزامنة السحابية (Supabase) — بدون مكتبات خارجية
   - التطبيق يبقى يعمل بدون إنترنت، وكل تغيير يُحفظ محلياً أولاً
   - عند توفر الإنترنت: تُرفع التغييرات وتُنزّل تغييرات الأجهزة الأخرى
   ===================================================================== */
const Cloud = (() => {
  const SKEY = 'daftar-cloud-v1';
  const DBKEY = 'daftar-db-v1';
  const KINDS = ['accounts', 'items', 'groups', 'invoices', 'vouchers', 'entries', 'transfers'];
  let st = (() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })();
  st.dirty = st.dirty || {};
  let snap = null, busy = false, lastErr = '', debounce = null;
  const financialKind = k => k === 'invoices' || k === 'vouchers';
  // Revision tokens are scoped to this company and never taken from a backup.
  function versionScope() {
    if (st.docVersionCompany !== st.company) {
      st.docVersionCompany = st.company;
      st.docVersions = {};
      st.docConflict = null;
      st.lastPull = null;
      st.privateRev = null;
    }
    st.docVersions = st.docVersions || {};
    return st.docVersions;
  }
  const docRevision = k => versionScope()[k] || null;
  function collectVersion(out, r) {
    if (!financialKind(r.kind) || st.dirty[r.kind + '/' + r.id] || r.data?.stockOnly) return;
    if (typeof r.updated_at !== 'string' || !Number.isFinite(Date.parse(r.updated_at))) return;
    if (!r.deleted && !cleanDoc(r.kind, r.data, r.id)) return;
    out[r.kind + '/' + r.id] = r.updated_at;
  }
  function commitVersions(out) { Object.assign(versionScope(), out); }
  function pendingExport() {
    const cur = recs();
    return { format: 'alnoor-pending-operations-v1', company: st.company,
      conflict: st.docConflict || null, at: new Date().toISOString(),
      records: Object.keys(st.dirty).map(k => ({ key:k, data:cur[k] ? JSON.parse(cur[k]) : null,
        deleted: !cur[k], expected_updated_at: docRevision(k) })) };
  }
  function exportPending() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(pendingExport(),null,2)],{type:'application/json'}));
    const a=document.createElement('a'); a.href=url; a.download='alnoor-pending-operations-'+Date.now()+'.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),2000);
  }

  const saveSt = () => { try { localStorage.setItem(SKEY, JSON.stringify(st)); return true; } catch (e) { return false; } };
  const cfg = () => {
    const c = window.DAFTAR_CLOUD || {};
    const qaURL = 'https://uyyrbeyqbasxtctedgvd.supabase.co';
    const qaOrigin = 'https://alnoor-qa-uyyrbeyq.jahooahmad5.workers.dev';
    if (location.origin !== qaOrigin || c.qaOrigin !== qaOrigin || c.url !== qaURL ||
        !/^sb_publishable_/.test(c.key || '') ||
        (st.url && st.url.trim().replace(/\/+$/, '') !== qaURL))
      return {url:'',key:''};
    return {url:qaURL,key:c.key};
  };
  const configured = () => !!(cfg().url && cfg().key);
  const linked = () => configured() && !!st.session && !!st.company;
  // Legacy queues had no company field; preserve their current association if known.
  if (st.company && Array.isArray(st.rejQ)) st.rejQ.forEach(x => { if (!x.company) x.company = st.company; });
  const pending = () => Object.keys(st.dirty).length + (st.rejQ || []).length;

  /* ---------- تتبّع التغييرات ---------- */
  function recs() {
    const m = {};
    for (const k of KINDS) for (const r of db[k] || (db[k] = [])) m[k + '/' + r.id] = JSON.stringify(r);
    m['settings/main'] = JSON.stringify(db.settings);
    m['seq/main'] = JSON.stringify(db.seq);
    return m;
  }
  function track() {
    if (window.__tabInactive || (st.owner && db.__salesProjection)) return false;
    const now = recs();
    let durable = true;
    // منسجّل التغييرات حتى لو انتهى تسجيل الدخول (الشركة لسا مربوطة) — هيك بترتفع أول ما ترجع تسجّل دخول
    if (snap && configured() && st.company) {
      // منسجّل وقت أول تغيير ما ارتفع (حتى ننبّه إذا طوّل)
      for (const k in now) if (now[k] !== snap[k]) st.dirty[k] = st.dirty[k] || Date.now();
      for (const k in snap) if (!(k in now)) st.dirty[k] = st.dirty[k] || Date.now();
      durable = saveSt(); if (linked()) schedule(1500);
    }
    snap = now; pill();
    if (!durable) toast('تعذّر حفظ قائمة المزامنة — لا تغلق البرنامج قبل إعادة الحفظ', 1);
    return durable;
  }
  function markAllDirty() { st.dirty = {}; Object.keys(recs()).forEach(k => (st.dirty[k] = 1)); saveSt(); }

  /* ---------- الاتصال بـ Supabase ---------- */
  async function http(path, opt = {}, auth = true) {
    const { url, key } = cfg();
    const session = auth ? await ensureToken() : null;
    // Do not send an old request under a different account after awaiting refresh.
    if (auth && (st.session !== session || cfg().url !== url || cfg().key !== key))
      throw new Error('تغيّرت جلسة الدخول — أُلغيت العملية القديمة');
    const h = { apikey: key, 'Content-Type': 'application/json', ...(opt.headers || {}) };
    if (auth) h.Authorization = 'Bearer ' + session.access_token;
    // حاجز الاستعادة على الخادم: البروتوكول وجيل الاستعادة المعروف لهالشركة
    if (path.startsWith('/rest/')) { h['x-alnoor-protocol'] = '2'; h['x-alnoor-generation'] = String((st.company && st.genCompany === st.company && st.gen) || 0); }
    let r;
    try { r = await fetch(url + path, { ...opt, headers: h }); }
    catch (e) { throw new Error('تعذّر الاتصال بالسيرفر (تحقق من الإنترنت أو رابط المشروع)'); }
    const txt = await r.text(); let j = null;
    try { j = txt ? JSON.parse(txt) : null; } catch (e) { /* */ }
    if (!r.ok) {
      const msg = (j && (j.msg || j.message || j.error_description || j.error)) || ('HTTP ' + r.status);
      const e = new Error(translate(msg)); e.status = r.status; throw e;
    }
    return j;
  }
  function translate(m) {
    const t = String(m);
    if (/ALNOOR_MFA_REQUIRED/i.test(t)) return 'يتطلب الحساب رمز التحقق بخطوتين — افتح الإعدادات واضغط حماية تسجيل الدخول';
    if (/factor.*friendly name|factor.*already exists/i.test(t)) return 'يوجد إعداد مصادقة سابق — حدّث البرنامج ثم أعد محاولة التفعيل';
    if (/too many.*factor|maximum.*factor|factor.*limit/i.test(t)) return 'بلغ الحساب الحد الأقصى لإعدادات المصادقة — تواصل مع المسؤول لمراجعة الإعدادات غير المكتملة';
    if (/Invalid login credentials/i.test(t)) return 'الإيميل أو كلمة السر غير صحيحة';
    if (/Email not confirmed/i.test(t)) return 'لم يتم تأكيد الإيميل بعد — افتح رسالة التأكيد في بريدك';
    if (/already registered/i.test(t)) return 'هذا الإيميل مسجّل مسبقاً — استخدم «دخول»';
    if (/Password should be/i.test(t)) return 'كلمة السر قصيرة (6 أحرف على الأقل)';
    if (/Invalid API key|No API key/i.test(t)) return 'مفتاح الربط غير صحيح';
    if (/relation .* does not exist|Could not find the table/i.test(t)) return 'جداول قاعدة البيانات غير موجودة — شغّل ملف supabase.sql أولاً';
    return t;
  }
  function setSession(j) {
    st.session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, email: j.user?.email, uid: j.user?.id };
    return saveSt();
  }
  // A refresh token may be rotated by the server. Share one refresh per
  // session, and never apply a response to a logged-out/replaced session.
  let tokenRefresh = null;
  async function ensureToken() {
    const session = st.session;
    if (!session) throw new Error('يجب تسجيل الدخول');
    if (Date.now() < session.expires_at - 60000) return session;
    const { url, key } = cfg();
    const current = () => st.session === session && cfg().url === url && cfg().key === key;
    if (tokenRefresh?.session === session && tokenRefresh.url === url && tokenRefresh.key === key)
      return tokenRefresh.promise;
    const job = { session, url, key, promise: null };
    job.promise = (async () => {
      const r = await fetch(url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
      const j = await r.json().catch(() => ({}));
      if (!current()) throw new Error('تغيّرت جلسة الدخول — أُلغيت العملية القديمة');
      if (!r.ok) {
        if (r.status === 400 || r.status === 401) { st.session = null; saveSt(); }
        throw new Error('انتهت الجلسة، سجّل الدخول من جديد');
      }
      if (!j || typeof j.access_token !== 'string' || !j.access_token ||
          typeof j.refresh_token !== 'string' || !j.refresh_token ||
          (session.uid && j.user?.id !== session.uid))
        throw new Error('رد تجديد الجلسة غير صالح');
      setSession(j);
      return st.session;
    })();
    tokenRefresh = job;
    try { return await job.promise; }
    finally { if (tokenRefresh === job) tokenRefresh = null; }
  }


  /* ---------- MFA: opt-in manager TOTP, verified by Supabase Auth ---------- */
  function createMfaClient({call,ask,alive,claims,newFactorName=()=> 'Alnoor-'+crypto.randomUUID()}) {
  const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
  const check=()=>{if(!alive())throw Error('تغيّرت جلسة الدخول — أُلغيت العملية');};
  const request=async(s,path,method='GET',body)=>{check();const result=await call(s,path,method,body);check();return result;};
  const uid=s=>s?.user?.id;
  function validate(s){if(!uid(s)||typeof s.access_token!=='string'||!s.access_token||typeof s.refresh_token!=='string'||!s.refresh_token)throw Error('رد تسجيل الدخول غير صالح');return s;}
  function verified(user){
    // Auth omits the factors property for users with no factors.
    const factors=user?.factors;
    if(factors===undefined)return [];
    if(!Array.isArray(factors)||factors.some(f=>!f||!validId(f.id)||!['verified','unverified'].includes(f.status)||typeof f.factor_type!=='string'))throw Error('تعذّر التحقق من إعدادات الحماية');
    return factors.filter(f=>f.status==='verified');
  }
  async function getUser(s){validate(s);const u=await request(s,'/user');if(u?.id!==uid(s))throw Error('تغيّر الحساب أثناء التحقق');return u;}
  async function complete(s,factors,secret){
    const choices=factors.filter(f=>f.factor_type==='totp'&&validId(f.id));
    if(!choices.length)throw Error('الحساب محمي بعامل تحقق غير مدعوم — تواصل مع المسؤول لاستعادة الدخول');
    const reply=await ask({title:secret?'تفعيل حماية الدخول':'التحقق بخطوتين',factors:choices,secret});check();
    if(!reply)throw Error('أُلغيت عملية التحقق');
    const id=reply.factorId,code=String(reply.code||'').trim();
    if(!choices.some(f=>f.id===id)||!/^\d{6}$/.test(code))throw Error('أدخل رمز التحقق المكوّن من 6 أرقام');
    const prefix='/factors/'+encodeURIComponent(id);
    const ch=await request(s,prefix+'/challenge','POST',{});
    if(!validId(ch?.id))throw Error('تعذّر إنشاء تحدي التحقق');
    let next=await request(s,prefix+'/verify','POST',{challenge_id:ch.id,code});
    if(!next?.user&&next?.access_token)next={...next,user:await request({access_token:next.access_token},'/user')};
    validate(next);
    const c=claims(next.access_token);
    if(uid(next)!==uid(s)||c?.sub!==uid(s)||c?.aal!=='aal2')throw Error('لم يؤكد الخادم التحقق بخطوتين');
    return next;
  }
  async function stepUp(s){
    validate(s);check();
    // Never decide MFA from the password-token response. Fetch the authoritative
    // user with this candidate token before installing any local session.
    const user=await getUser(s);
    const factors=verified(user);
    if(!factors.length&&Array.isArray(s.user.factors)&&s.user.factors.some(f=>f?.status==='verified'))
      throw Error('تغيّرت إعدادات الحماية — أعد تسجيل الدخول');
    const fresh={...s,user};
    if(!factors.length)return fresh;
    const c=claims(s.access_token);
    if(c?.aal==='aal2'&&c?.sub===uid(s))return fresh;
    return complete(fresh,factors);
  }
  async function enroll(s){
    validate(s);const user=await getUser(s);s={...s,user};
    if(verified(user).length)return stepUp(s);
    // Each explicit setup attempt has its own nonempty name. Auth reserves names
    // even for abandoned unverified factors; never remove a factor to retry.
    const friendly_name=newFactorName();
    if(typeof friendly_name!=='string'||!/^Alnoor-[a-zA-Z0-9-]{1,60}$/.test(friendly_name))throw Error('تعذّر إنشاء اسم المصادقة');
    const f=await request(s,'/factors','POST',{factor_type:'totp',issuer:'Alnoor Accounting',friendly_name});
    const secret=f?.totp?.secret;
    if(!validId(f?.id)||typeof secret!=='string'||!/^[A-Z2-7=]{16,128}$/i.test(secret))throw Error('تعذّر إنشاء مفتاح تطبيق المصادقة');
    // Never delete a factor automatically after an uncertain verification response.
    return complete(s,[{id:f.id,factor_type:'totp',friendly_name:'Alnoor'}],secret);
  }
  return {stepUp,enroll,getUser};
}
  let mfaBusy=false;
  function jwtClaims(token){
    try {const b=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(b.padEnd(Math.ceil(b.length/4)*4,'=')));}catch(e){return null;}
  }
  function mfaDialog({title,factors,secret,password=false}){
    return new Promise(resolve=>{
      const dlg=document.createElement('dialog');dlg.dir='rtl';
      dlg.style.cssText='max-width:min(420px,92vw);padding:20px;z-index:2000';
      const form=document.createElement('form');form.method='dialog';
      const h=document.createElement('h3');h.textContent=title;form.append(h);
      const paragraph=t=>{const p=document.createElement('p');p.textContent=t;form.append(p);};
      let select=null;
      if(secret){
        paragraph('افتح Google Authenticator أو تطبيق مصادقة موثوق، واختر إدخال مفتاح إعداد يدوياً، بنوع يعتمد على الوقت. احفظ المفتاح في مكان آمن خارج الهاتف؛ لا تشاركه.');
        const key=document.createElement('input');key.type='text';key.value=secret;key.readOnly=true;key.dir='ltr';key.autocomplete='off';key.setAttribute('aria-label','مفتاح الإعداد');key.style.width='100%';key.onclick=()=>key.select();form.append(key);
      }
      if(!password){
        paragraph('أدخل الرمز الحالي من تطبيق المصادقة.');
        if(factors?.length>1){
          select=document.createElement('select');select.setAttribute('aria-label','تطبيق المصادقة');
          for(const [i,f] of factors.entries()){const o=document.createElement('option');o.value=f.id;o.textContent=f.friendly_name||('تطبيق '+(i+1));select.append(o);}form.append(select);
        }
      } else paragraph('أعد إدخال كلمة مرور حساب المدير لتفعيل الحماية. تحتاج اتصالاً بالإنترنت.');
      const input=document.createElement('input');input.type=password?'password':'text';input.autocomplete=password?'current-password':'one-time-code';input.required=true;
      input.setAttribute('aria-label',password?'كلمة المرور':'رمز التحقق');input.dir='ltr';input.style.width='100%';
      if(!password){input.inputMode='numeric';input.maxLength=6;}form.append(input);
      const err=document.createElement('p');err.className='bad';err.setAttribute('role','alert');form.append(err);
      const buttons=document.createElement('div');buttons.className='form-actions';
      const ok=document.createElement('button');ok.type='submit';ok.className='btn pri';ok.textContent='تأكيد';
      const cancel=document.createElement('button');cancel.type='button';cancel.className='btn';cancel.textContent='إلغاء';buttons.append(ok,cancel);form.append(buttons);dlg.append(form);document.body.append(dlg);
      let finished=false;
      const finish=value=>{if(finished)return;finished=true;input.value='';dlg.remove();resolve(value);};
      cancel.onclick=()=>finish(null);dlg.addEventListener('cancel',e=>{e.preventDefault();finish(null);});dlg.addEventListener('close',()=>finish(null));
      form.onsubmit=e=>{e.preventDefault();let code=input.value;
        if(!password){code=code.trim().replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));if(!/^\d{6}$/.test(code)){err.textContent='الرمز يجب أن يتكون من 6 أرقام';return;}}
        finish(password?code:{code,factorId:select?select.value:factors[0].id});
      };
      try{dlg.showModal();input.focus();}catch(e){finish(null);}
    });
  }
  function mfaScope(){
    const session=st.session,company=st.company,{url,key}=cfg();
    return ()=>st.session===session&&st.company===company&&cfg().url===url&&cfg().key===key&&!window.__tabInactive;
  }
  function mfaClient(alive){
    return createMfaClient({alive,claims:jwtClaims,ask:mfaDialog,
      call:(s,path,method,body)=>http('/auth/v1'+path,{method,headers:{Authorization:'Bearer '+s.access_token},...(body===undefined?{}:{body:JSON.stringify(body)})},false)});
  }
  async function runMfa(fn){
    if(mfaBusy||busy||window.__tabInactive)throw Error('توجد عملية مزامنة أو تحقق جارية — حاول مجدداً');
    mfaBusy=true;try{return await fn();}finally{mfaBusy=false;}
  }
  async function passwordLogin(email,password){
    return runMfa(async()=>{
      const alive=mfaScope(),client=mfaClient(alive);
      const j=await http('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})},false);
      if(!alive())throw Error('تغيّرت جلسة الدخول');
      return client.stepUp(j);
    });
  }
  async function manageMfa(){
    return runMfa(async()=>{
      if(!navigator.onLine)throw Error('يتطلب التحقق اتصالاً بالإنترنت');
      if(verifiedRequest()&&!st.session)throw Error('أكمل تسجيل الدخول لاستعادة الجلسة');
      const current=await ensureToken(),alive=mfaScope(),client=mfaClient(alive);
      const old={...current,user:{id:current.uid,email:current.email}};
      const user=await client.getUser(old);let next={...old,user};
      if(user.factors?.some(f=>f.status==='verified')){
        if(jwtClaims(current.access_token)?.aal==='aal2'){toast('التحقق بخطوتين مفعّل لهذه الجلسة ✓');return;}
        next=await client.stepUp(next);
      }else{
        if(!st.owner)throw Error('تفعيل الحماية من حساب المدير فقط');
        if(verifiedRequest()||pending()||window.__savingDocument)throw Error('أكمل المزامنة والاستعادة قبل تفعيل الحماية');
        if(await http('/rest/v1/rpc/mfa_guard_ready',{method:'POST',body:'{}'})!==true)throw Error('حماية الخادم ليست جاهزة — لم يتم تفعيل أي عامل');
        const password=await mfaDialog({title:'تأكيد كلمة المرور',password:true});
        if(password===null||!alive())throw Error('أُلغي التفعيل');
        const fresh=await http('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:current.email,password})},false);
        if(!alive()||fresh?.user?.id!==current.uid)throw Error('تغيّر الحساب — أُلغي التفعيل');
        next=await client.enroll(fresh);
      }
      if(!alive()||next.user?.id!==current.uid)throw Error('تغيّرت جلسة الدخول');
      if(!setSession(next))throw Error('تعذّر حفظ الجلسة الجديدة. لا تمسح بيانات التطبيق؛ أعد تسجيل الدخول');
      lastErr='';toast('تم التحقق بخطوتين ✓');schedule(300);
    });
  }
  function bindMfaButton(el,rerender){
    const b=$('#cMfa',el);if(!b)return;
    b.onclick=async()=>{b.disabled=true;try{await manageMfa();}catch(e){toast(e.message,1);}finally{b.disabled=false;rerender();}};
  }

  // Only release demonstrably independent new cash sales after a rolled-back batch.
  // Never split an invoice/receipt, return, transfer, deletion or catalog update.
  function independentConflictSales(rows, conflict, revision, ledger) {
    if(!conflict || !financialKind(conflict.kind) || !conflict.id) return [];
    if(rows.some(r=>!financialKind(r.kind)&&r.kind!=='seq')) return [];
    if(rows.some(r=>financialKind(r.kind)&&r.deleted)) return [];
    const conflictKey=conflict.kind+'/'+conflict.id;
    return rows.filter(r=>{
      const d=r.data;
      if(r.kind!=='invoices'||r.kind+'/'+r.id===conflictKey||r.deleted||!d||d.type!=='sale'||d.pay!=='cash'||d.returnOf||d.costPosting||revision('invoices/'+r.id)!==null) return false;
      if((ledger.vouchers||[]).some(v=>v.inv===r.id||v.fxSettlement?.invoiceId===r.id)) return false;
      if((ledger.invoices||[]).some(i=>i.returnOf===r.id)) return false;
      if(rows.some(x=>x.kind==='vouchers'&&x.data&&(x.data.inv===r.id||x.data.fxSettlement?.invoiceId===r.id))) return false;
      if(rows.some(x=>x.kind==='invoices'&&x.data?.returnOf===r.id)) return false;
      return true;
    });
  }
  async function releaseIndependentSales(rows,sent,conflict) {
    const company=st.company,user=st.session?.uid;
    const eligible=independentConflictSales(rows,conflict,docRevision,db);
    if(!eligible.length)return 0;
    const records=eligible.map(({company_id,...r})=>({...r,expected_updated_at:null}));
    const result=await http('/rest/v1/rpc/save_records_if_current',{method:'POST',
      body:JSON.stringify({p_company:company,p_records:records})});
    if(st.company!==company||st.session?.uid!==user)throw Error('تغيّرت جلسة المزامنة');
    if(result?.status==='conflict')return 0;
    if(result?.status!=='saved'||!Array.isArray(result.documents)||result.documents.length!==eligible.length)
      throw Error('رد حفظ العمليات المستقلة غير صالح');
    const versions={};
    for(const r of result.documents){
      const k=r.kind+'/'+r.id;
      if(r.kind!=='invoices'||!eligible.some(x=>x.id===r.id)||versions[k]||!['saved','unchanged'].includes(r.status)||typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.updated_at)))
        throw Error('تأكيد العمليات المستقلة غير صالح');
      versions[k]=r.updated_at;
    }
    const before={...versionScope()},dirty={...st.dirty};
    commitVersions(versions);
    const now=recs();
    for(const k of Object.keys(versions))if(now[k]===sent[k])delete st.dirty[k];
    if(!saveSt()){st.docVersions=before;st.dirty=dirty;throw Error('لم يُحفظ تأكيد العمليات المستقلة');}
    return eligible.length;
  }

  const permissionDenied=e=>!!e&&(e.status===403||e.status===401&&/row-level|policy/i.test(e.message));
  // Isolate only plain representative documents. Never split a linked receipt,
  // return, deletion or a batch with catalog/transfer dependencies.
  function isolatedDeniedCandidates(rows,ledger) {
    if(rows.some(r=>r.deleted||(!financialKind(r.kind)&&r.kind!=='seq')))return [];
    return rows.filter(r=>{
      const d=r.data;
      if(r.kind!=='invoices'||!d||d.type!=='sale'||!['cash','credit'].includes(d.pay)||d.cur==='fx'||d.returnOf||d.costPosting)return false;
      if((ledger.vouchers||[]).some(v=>v.inv===r.id||v.fxSettlement?.invoiceId===r.id))return false;
      if((ledger.invoices||[]).some(v=>v.returnOf===r.id))return false;
      return !rows.some(v=>v.data&&(v.data.inv===r.id||v.data.fxSettlement?.invoiceId===r.id||v.data.returnOf===r.id));
    });
  }
  async function notifyDeniedIndependent(rows,sent) {
    const company=st.company,user=st.session?.uid;
    if(st.owner||!company||!user)return 0;
    const candidates=isolatedDeniedCandidates(rows,db);
    // Keep an exact, durable fingerprint so retries do not repeatedly notify
    // the manager about the same local proposal. Do not clear the local ledger.
    st.deniedNotices=st.deniedNotices||{};
    let count=0;
    for(const r of candidates){
      const k=r.kind+'/'+r.id, fingerprint=JSON.stringify([company,user,sent[k]]);
      if(st.company!==company||st.session?.uid!==user||recs()[k]!==sent[k])continue;
      if(st.deniedNotices[k]===fingerprint)continue;
      try{
        const {company_id,...record}=r;
        const result=await http('/rest/v1/rpc/save_records_if_current',{method:'POST',body:JSON.stringify({p_company:company,p_records:[{...record,expected_updated_at:docRevision(k)}]})});
        if(st.company!==company||st.session?.uid!==user)throw Error('تغيّرت الجلسة');
        if(result?.status==='conflict')continue;
        if(result?.status!=='saved'||result.documents?.length!==1)throw Error('رد حفظ غير صالح');
        const a=result.documents[0];
        if(a.kind!==r.kind||a.id!==r.id||!['saved','unchanged'].includes(a.status)||typeof a.updated_at!=='string'||!Number.isFinite(Date.parse(a.updated_at)))throw Error('رد حفظ غير صالح');
        const old={...versionScope()},dirty={...st.dirty};
        versionScope()[k]=a.updated_at;if(recs()[k]===sent[k])delete st.dirty[k];
        if(!saveSt()){st.docVersions=old;st.dirty=dirty;throw Error('لم يحفظ تأكيد المزامنة');}
      }catch(e){
        if(!permissionDenied(e))throw e;
        if(st.company!==company||st.session?.uid!==user||recs()[k]!==sent[k])continue;
        queueReject(r);
        st.deniedNotices[k]=fingerprint;
        if(!saveSt()){delete st.deniedNotices[k];throw Error('لم يتم حفظ حالة إشعار المدير');}
        count++;
      }
    }
    await sendRejects();
    return count;
  }

  /* ---------- رفع وتنزيل ---------- */
  async function push() {
    versionScope();
    if(st.cloudAcceptance) await finishCloudAcceptance();
    if (expired()) return; // الاشتراك خلص: السيرفر رح يرفض — منخلّي التعديلات لحتى يتجدد
    if (window.Store && (await Store.flush()) === false) throw new Error('تعذّر تأكيد الحفظ على الجهاز — لم تُرفع التغييرات بعد');
    if (!saveSt()) throw new Error('تعذّر حفظ قائمة المزامنة على الجهاز');
    // موبايل المندوب (وضع البيّاع) بيرفع فواتيره وسنداتها بس — ما بيلمس المواد ولا الحسابات ولا الإعدادات
    // (هيك ما بيرجّع سعر قديم فوق تعديلات المدير)
    if (typeof isSeller === 'function' && isSeller()) {
      let dropped = false;
      for (const k of Object.keys(st.dirty)) if (!/^(invoices|vouchers|seq)\//.test(k)) { delete st.dirty[k]; dropped = true; }
      // تنزيل كامل من جديد (مرة وحدة، أو إذا انشالت تعديلات محلية): هيك بياخد أسعار المدير يلي كانت متجاهلة
      if (dropped || !st.fullPull1 || !st.fullPull2) { st.lastPull = null; st.fullPull1 = 1; st.fullPull2 = 1; saveSt(); }
    }
    if(st.privateSales || db.__salesProjection) {
      for(const d of db.invoices) if(d.stockOnly) delete st.dirty['invoices/'+d.id];
    }
    const keys = Object.keys(st.dirty); if (!keys.length) { if (!st.owner) await sendRejects(); return; }
    const cur = recs(), sent = {};
    // Upload dependencies before the documents that reference them.
    const rank=k=>({accounts:0,items:1,groups:2,settings:3,invoices:4,vouchers:5,entries:6,transfers:7,seq:8}[k.split('/')[0]]??9);
    const dates=new Map(db.invoices.map(d=>['invoices/'+d.id,[d.returnOf?1:0,d.date||'',num(d.created)]]));
    keys.sort((a,b)=>{
      const r=rank(a)-rank(b);if(r)return r;
      const A=dates.get(a),B=dates.get(b);
      return A&&B?A[0]-B[0]||A[1].localeCompare(B[1])||A[2]-B[2]:0;
    });
    const rows = keys.map(k => {
      const i = k.indexOf('/'), kind = k.slice(0, i), id = k.slice(i + 1);
      sent[k] = cur[k];
      return { company_id: st.company, kind, id, data: cur[k] ? JSON.parse(cur[k]) : null, deleted: !cur[k] };
    });
    if (rows.some(r => financialKind(r.kind))) {
      // All pending dependencies and documents share one transaction. Never fall back
      // to the legacy unconditional upsert if this RPC fails or reports a conflict.
      const company=st.company, user=st.session?.uid;
      const records=rows.map(({company_id,...r}) => ({...r,
        ...(financialKind(r.kind) ? {expected_updated_at:docRevision(r.kind+'/'+r.id)} : {})}));
      if(records.length>10000) throw new Error('عمليات كثيرة معلّقة — صدّرها قبل المتابعة');
      let result;
      try{result=await http('/rest/v1/rpc/save_records_if_current',{method:'POST',body:JSON.stringify({p_company:company,p_records:records})});}
      catch(e){
        if(!st.owner&&permissionDenied(e)&&st.company===company&&st.session?.uid===user){
          const n=await notifyDeniedIndependent(rows,sent);
          if(n)throw Error('تم حفظ '+n+' تعديل مرفوض للمراجعة — بقيت العمليات الأصلية محفوظة؛ راجع المدير');
        }
        throw e;
      }
      if(st.company!==company || st.session?.uid!==user) throw new Error('تغيّرت جلسة المزامنة');
      if(result?.status==='conflict') {
        st.docConflict={company,kind:result.document?.kind,id:result.document?.id,at:Date.now()};
        if(!saveSt()) throw new Error('تعذّر حفظ تنبيه التعارض — العمليات الأصلية باقية');
        const released=await releaseIndependentSales(rows,sent,st.docConflict);
        toast(released?'تم رفع '+released+' فاتورة نقدية مستقلة؛ بقي المستند المتعارض للمراجعة':'⚠️ تعارض تعديل مستند: بقي تعديلك محفوظاً على الجهاز ولم يُستبدل تعديل السحابة',1);
        throw new Error('تعارض مستند — صدّر العمليات المعلّقة قبل أي استبدال للبيانات');
      }
      if(result?.status!=='saved' || !Array.isArray(result.documents)) throw new Error('رد حفظ المستندات غير صالح');
      const expected=rows.filter(r=>financialKind(r.kind)), versions={};
      for(const r of result.documents) {
        const k=r.kind+'/'+r.id;
        if(!expected.some(x=>x.kind===r.kind && x.id===r.id) || versions[k] ||
          !['saved','unchanged'].includes(r.status) || typeof r.updated_at!=='string' || !Number.isFinite(Date.parse(r.updated_at)))
          throw new Error('رد إصدار مستند غير صالح — بقيت العمليات معلّقة');
        versions[k]=r.updated_at;
      }
      if(Object.keys(versions).length!==expected.length) throw new Error('رد حفظ ناقص — بقيت العمليات معلّقة');
      const oldVersions={...versionScope()},oldDirty={...st.dirty},oldConflict=st.docConflict;
      commitVersions(versions);
      const now=recs();
      keys.forEach(k=>{if(now[k]===sent[k]) delete st.dirty[k];});
      st.docConflict=null;
      if(!saveSt()) {
        st.docVersions=oldVersions;st.dirty=oldDirty;st.docConflict=oldConflict;
        throw new Error('لم يُحفظ تأكيد المزامنة على الجهاز — ستُعاد المحاولة دون تكرار');
      }
      if(!st.owner) await sendRejects();
      return;
    }
    const up = list => http('/rest/v1/records?on_conflict=company_id,kind,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(list) });
    const denied = e => e && (e.status === 403 || e.status === 401 && /row-level|policy/i.test(e.message) || /row-level security|violates/i.test(e.message));
    for (let i = 0; i < rows.length; i += 400) {
      const part = rows.slice(i, i + 400);
      try { await up(part); }
      catch (e) {
        if (!denied(e)) throw e;
        // السيرفر رفض شي (مثلاً المندوب عم يعدّل فاتورة عدّلها المدير): منرفع وحدة وحدة، والمرفوض منرجّعه من السحابة
        let bad = 0;
        for (const r of part) {
          try { await up([r]); }
          catch (e2) {
            if (!denied(e2)) throw e2;
            const k = r.kind + '/' + r.id;
            // Never drop a denied owner write or a newer local edit.
            if (st.owner) throw e2;
            if (recs()[k] !== sent[k]) continue;
            if (r.kind !== 'invoices' && r.kind !== 'vouchers') throw e2;
            queueReject(r); // durable queue must succeed before removing dirty state
            bad++; delete st.dirty[k]; sent[k] = undefined;
          }
        }
        if (bad) {
          st.lastPull = null; st.privateRev=null; saveSt();
          toast(`⚠️ ${bad} تعديل لم تقبله السحابة (مسموح للمدير فقط) — أُعيدت النسخة الأصلية${st.owner ? '' : '، وأُرسل تعديلك إلى المدير ليقرّر'}`, 1);
        }
      }
    }
    const now = recs();
    keys.forEach(k => { if (now[k] === sent[k]) delete st.dirty[k]; });
    saveSt();
    if (!st.owner) await sendRejects();
  }
  /* ---------- تعديلات المندوب يلي انرفضت ----------
     المندوب عدّل فاتورته/سنده وهو بلا نت، والمدير كان عدّلها قبله (أو مو إله): السيرفر بيرفض تعديله.
     بدل ما يضيع: منبعته لجدول لحاله، والمدير بيشوفه على موبايله وبيقرّر (يعتمده أو يتجاهله) */
  function queueReject(r) {
    const old = st.rejQ || [];
    const q = old.filter(x => !(x.company === st.company && x.kind === r.kind && x.id === r.id));
    q.push({ company: st.company, kind: r.kind, id: r.id, data: r.deleted ? null : r.data, rep: (typeof myRep === 'function' && myRep()) || '' });
    st.rejQ = q;
    if (!saveSt()) { st.rejQ = old; throw new Error('تعذّر حفظ التعديل المرفوض على الجهاز — لم تُحذف العملية المحلية'); }
  }
  async function sendRejects() {
    if (!st.rejQ || !st.rejQ.length) return;
    const list = st.rejQ.filter(x => x.company === st.company).slice(0, 25);
    if (!list.length) return;
    try {
      await http('/rest/v1/rejected_edits', { method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(list.map(x => ({ company_id: st.company, kind: x.kind, rec_id: x.id, data: x.data, rep: String(x.rep || '').slice(0, 60) }))) });
      st.rejQ = (st.rejQ || []).filter(x => !list.includes(x)); saveSt();
    } catch (e) { /* ما في نت، أو المدير لسا ما شغّل supabase.sql الجديد — منحاول بالمزامنة الجاية */ }
  }
  // موبايل المدير: جيب التعديلات المرفوضة (الأحدث لكل فاتورة/سند)
  let rejects = [], rejBusy = false;
  async function rejFetch() {
    if (rejBusy || !linked() || !st.owner) return;
    rejBusy = true;
    try {
      const rows = await http(`/rest/v1/rejected_edits?company_id=eq.${st.company}&select=id,kind,rec_id,data,rep,created_at&order=id.desc&limit=200`) || [];
      const seen = {}, out = [], junk = [];
      for (const r of rows) {
        const k = r.kind + '/' + r.rec_id;
        if (seen[k]) { seen[k].ids.push(r.id); continue; }
        const ok = ['invoices', 'vouchers'].includes(r.kind) && RX_ID.test(String(r.rec_id || ''));
        const data = ok && r.data != null ? cleanDoc(r.kind, r.data, r.rec_id) : null;
        const cur = ok ? db[r.kind].find(x => x.id === r.rec_id) : null;
        // بيانات غريبة، أو حذف لشي مش موجود، أو تعديل صار هو نفسه الموجود: ما في شي تقرّره
        if (!ok || (r.data != null && !data) || (!data && !cur) || (data && cur && same(data, cur))) { junk.push(r.id); seen[k] = { ids: junk }; continue; }
        const x = { ids: [r.id], kind: r.kind, id: r.rec_id, data, rep: txt(r.rep, 60), at: r.created_at };
        seen[k] = x; out.push(x);
      }
      if (junk.length) rejDel(junk).catch(() => {});
      rejects = out;
    } catch (e) { /* الجدول لسا ما انعمل — ما في شي نبيّنه */ }
    rejBusy = false;
    if (typeof rejectsBar === 'function') rejectsBar();
  }
  // موبايل المدير: آخر مرة وصل شي من موبايل كل مندوب (وقت السيرفر)
  let repSeen = {}, seenBusy = false;
  async function repSeenFetch() {
    if (seenBusy || !linked() || !st.owner) return;
    seenBusy = true;
    try {
      const reps = (await posList()).filter(r => r.approved && r.user_id);
      const out = {};
      for (const r of reps) {
        const l = await http(`/rest/v1/records?company_id=eq.${st.company}&updated_by=eq.${encodeURIComponent(r.user_id)}&select=updated_at&order=updated_at.desc&limit=1`);
        const t = l && l[0] && Date.parse(l[0].updated_at);
        if (t && (!out[r.name] || t > out[r.name])) out[r.name] = t;
      }
      repSeen = out;
    } catch (e) { /* ما في نت أو الجدول لسا ما انعمل */ }
    seenBusy = false;
    if (typeof repSeenFill === 'function') repSeenFill();
  }
  const rejDel = ids => http(`/rest/v1/rejected_edits?company_id=eq.${st.company}&id=in.(${ids.map(Number).filter(Number.isFinite).join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  // المدير قرّر: منشيله من السحابة ومن القائمة
  async function rejDone(x) {
    await rejDel(x.ids);
    rejects = rejects.filter(r => r !== x);
    if (typeof rejectsBar === 'function') rejectsBar();
  }
  // مقارنة بغض النظر عن ترتيب المفاتيح (السيرفر بيرجّع المفاتيح بترتيب تاني)
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}'
    : JSON.stringify(v ?? null);
  const same = (a, b) => canon(a) === canon(b);
  /* ---------- تنظيف يلي جاي من السحابة ----------
     الفواتير والسندات والترقيم ممكن يكتبهن موبايل المندوب، فما منثق فيهن: منتأكد من شكل كل خانة
     (رقم = رقم، تاريخ = تاريخ، نوع من الأنواع المعروفة…) وأي شي غريب منرفضه — هيك ما بيوصل كود مخبّى لشاشة المدير */
  const RX_ID = /^[A-Za-z0-9_-]{1,80}$/, RX_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const nOr = (v, d = 0) => { const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(x) ? x : d; };
  const idOr = v => (v == null || v === '' ? '' : typeof v === 'string' && RX_ID.test(v) ? v : null);
  const txt = (v, max = 300) => (v == null ? '' : String(v).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, max));
  function cleanDoc(kind, d, rid) {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.id !== rid || !RX_ID.test(String(d.id))) return null;
    if (!RX_DATE.test(String(d.date || '')) || !['base', 'fx', undefined, ''].includes(d.cur)) return null;
    const refs = kind === 'invoices' ? [d.party, d.cashAcc] : [d.acc, d.cashAcc, d.inv];
    if (refs.some(v => idOr(v) === null)) return null;
    if (!Number.isFinite(nOr(d.no, NaN))) return null; // رقم المستند لازم يكون رقم
    const o = { ...d, no: nOr(d.no), created: nOr(d.created), cur: d.cur || 'base', rate: d.cur === 'fx' ? nOr(d.rate) : '' };
    if ('rep' in d) { if (d.rep == null || d.rep === '') delete o.rep; else o.rep = txt(d.rep, 60); }
    if ('note' in d) o.note = txt(d.note, 500);
    ['waReq', 'waSent', 'waSkip'].forEach(k => { if (k in d) o[k] = nOr(d[k]); });
    if (kind === 'invoices') {
      if (!['sale', 'purchase', 'saleReturn', 'purchaseReturn'].includes(d.type) || !['cash', 'credit'].includes(d.pay) || !Array.isArray(d.lines)) return null;
      if (d.lines.some(l => !l || typeof l !== 'object' || !RX_ID.test(String(l.item || '')))) return null;
      o.lines = d.lines.map(l => { const x = { ...l, qty: nOr(l.qty), price: nOr(l.price), cp: l.cp === '' || l.cp == null ? '' : nOr(l.cp) }; if ('vn' in l) { if (l.vn) x.vn = txt(l.vn, 80); else delete x.vn; } return x; });
      o.discount = nOr(d.discount); o.addition = nOr(d.addition);
      if ('addNote' in d) o.addNote = txt(d.addNote, 200);
    } else {
      if (!['receipt', 'payment'].includes(d.type)) return null;
      o.amount = nOr(d.amount);
    }
    return o;
  }
  let rejected = 0;
  // Notify only the signed-in representative about their own formerly visible
  // documents. Persist before removing them; never archive hidden financial data.
  function removalNotice() {
    const n=st.repRemovalNotice;
    return linked() && !st.owner && !st.coll && n?.company===st.company &&
      n.user===st.session?.uid && Array.isArray(n.keys) && n.keys.length ? n : null;
  }
  function noteRemovedDocuments(records) {
    if(!linked() || st.owner || st.coll || !st.session?.uid) return;
    const rep=localStorage.getItem('daftar_rep_name');
    if(!rep) return;
    const keys=records.filter(({kind,d})=>financialKind(kind)&&d&&!d.stockOnly&&
      d.rep===rep&&!st.dirty[kind+'/'+d.id]).map(({kind,d})=>kind+'/'+d.id);
    if(!keys.length) return;
    const previous=st.repRemovalNotice, old=removalNotice();
    st.repRemovalNotice={company:st.company,user:st.session.uid,keys:[...new Set([...(old?.keys||[]),...keys])]};
    if(!saveSt()) {st.repRemovalNotice=previous;throw Error('تعذّر حفظ تنبيه تغيّر المستندات — لم يُعتمد التنزيل');}
  }
  function repRemovalBar() {
    let bar=document.getElementById('repRemovalBar');
    const n=removalNotice();
    if(!n){bar?.remove();return;}
    if(!bar){
      bar=document.createElement('div');bar.id='repRemovalBar';bar.setAttribute('role','alert');
      bar.style.cssText='padding:12px;border:2px solid #b45309;background:#fff7ed;color:#78350f;position:sticky;top:0;z-index:1000';
      const msg=document.createElement('p');msg.dataset.msg='1';
      const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='اطلعت على التنبيه';
      b.onclick=()=>{
        const active=removalNotice();if(!active)return;
        st.repRemovalNotice=null;
        if(!saveSt()){st.repRemovalNotice=active;toast('تعذّر حفظ تأكيد التنبيه',1);return;}
        repRemovalBar();
      };
      bar.append(msg,b);document.body.prepend(bar);
    }
    bar.querySelector('[data-msg]').textContent='⚠️ لم يعد '+n.keys.length+' من مستنداتك السابقة متاحاً بعد المزامنة. قد يكون بسبب حذف أو استعادة أو تغيير صلاحيات. راجع المدير قبل إعادة إدخالها.';
  }
  function apply(r) {
    const k = r.kind + '/' + r.id;
    if (r.kind === 'seq') {
      const s = r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data : {}; let ch = false;
      for (const x in s) { const v = nOr(s[x], -1); if (v >= 0 && v < 1e9 && (db.seq[x] || 0) < v) { db.seq[x] = v; ch = true; } }
      return ch;
    }
    if ((r.kind === 'invoices' || r.kind === 'vouchers') && !r.deleted && r.data) {
      const c = cleanDoc(r.kind, r.data, r.id);
      if (!c) { rejected++; return false; }
      r = { ...r, data: c };
    }
    if (st.dirty[k]) return false; // تعديلي المحلي له الأولوية وسيُرفع
    if (r.kind === 'settings') {
      if (!r.data || same(r.data, db.settings)) return false;
      db.settings = { ...db.settings, ...r.data }; return true;
    }
    if (!KINDS.includes(r.kind)) return false;
    const arr = db[r.kind], i = arr.findIndex(x => x.id === r.id);
    if (r.deleted || !r.data) { if (i < 0) return false; noteRemovedDocuments([{kind:r.kind,d:arr[i]}]); arr.splice(i, 1); return true; }
    if (i >= 0) {
      if (same(arr[i], r.data)) return false;
      // منعدّل نفس الكائن بمكانه (مش منبدّله بكائن جديد) — هيك أي شاشة مفتوحة عليه (فاتورة، سند…) بتضل مربوطة فيه وما بيضيع حفظها
      const o = arr[i]; Object.keys(o).forEach(x => delete o[x]); Object.assign(o, r.data);
    }
    else arr.push(r.data);
    return true;
  }
  let pullNeedsWrite = false;
  async function privacyMode() {
    if(st.owner || st.coll) return {enabled:false};
    try {
      const mode=await http('/rest/v1/rpc/sales_privacy_mode',{method:'POST',body:JSON.stringify({p_company:st.company})});
      if(mode && typeof mode.enabled==='boolean') return mode;
      if(st.privateSales) throw new Error('تعذّر التحقق من صلاحيات القراءة الجديدة');
      return {enabled:false}; // older mock/server response
    } catch(e) {
      if(!st.privateSales && (e.status===404 || /Could not find the function|PGRST202/i.test(e.message))) return {enabled:false};
      throw e;
    }
  }
  async function pullPrivate(mode) {
    if(!mode.name || typeof mode.revision!=='string') throw new Error('هوية نقطة البيع غير مؤكدة');
    if(st.privateSales===st.company && db.__salesProjection===st.company && st.privateRev===mode.revision && !pullNeedsWrite) return false;
    const versions={};
    const company=st.company, staged={...seed(),__salesProjection:company,accounts:[],items:[],groups:[],invoices:[],vouchers:[],entries:[],transfers:[],seq:{...db.seq}};
    let kind='',id='';
    for(;;) {
      const rows=await http('/rest/v1/rpc/sales_private_page',{method:'POST',body:JSON.stringify({p_company:company,p_after_kind:kind,p_after_id:id,p_limit:500})});
      if(!Array.isArray(rows) || st.company!==company || window.__savingDocument) throw new Error('تأجل تنزيل بيانات نقطة البيع');
      for(const row of rows) {
        kind=row.kind; id=row.id;
        if(!row.data || row.deleted) continue;
        if(kind==='settings') { staged.settings={...seed().settings,...row.data}; continue; }
        if(kind==='seq') { for(const [k,v] of Object.entries(row.data)) if(num(v)>num(staged.seq[k])) staged.seq[k]=num(v); continue; }
        if(!KINDS.includes(kind)) throw new Error('نوع سجل غير صالح في نقطة البيع');
        const d=(kind==='invoices'||kind==='vouchers')?cleanDoc(kind,row.data,id):row.data;
        if(!d || d.id!==id) throw new Error('تعذّر قراءة سجل من نقطة البيع؛ بقيت البيانات المحلية محفوظة');
        staged[kind].push(d);
        collectVersion(versions,row);
      }
      if(rows.length<500) break;
    }
    // A changed scope or record set during a multi-page download requires retry;
    // never replace the local snapshot with a mixture of revisions.
    const check=await privacyMode();
    if(!check.enabled || check.name!==mode.name || check.revision!==mode.revision || st.company!==company || window.__savingDocument)
      throw new Error('تغيّرت بيانات نقطة البيع أثناء التنزيل — ستُعاد المحاولة');
    const changed=!same(staged,db);
    // Keep unsent real documents, including those created while the network was busy.
    for(const k of ['invoices','vouchers']) for(const d of db[k]) {
      if(d.stockOnly || !st.dirty[k+'/'+d.id]) continue;
      const i=staged[k].findIndex(x=>x.id===d.id);
      if(i<0) staged[k].push(d); else staged[k][i]=d;
    }
    // A verified complete projection may omit deleted or newly restricted documents.
    // Dirty documents were retained above, so never notify as if they were removed.
    noteRemovedDocuments(['invoices','vouchers'].flatMap(kind=> {
      const visible=new Set(staged[kind].filter(d=>!d.stockOnly).map(d=>d.id));
      return db[kind].filter(d=>!visible.has(d.id)).map(d=>({kind,d}));
    }));
    // Persist the scope marker FIRST; a crash between writes must not let an owner
    // session upload a redacted snapshot as a complete company database.
    st.privateSales=company; st.privateRev=null;
    if(!saveSt()) throw new Error('تعذّر حفظ نطاق الصلاحيات — لم تُستبدل البيانات');
    const raw=JSON.stringify(staged);
    if(window.Store) { if(!(await Store.write(raw))) throw new Error('تعذّر حفظ نسخة نقطة البيع؛ لم تُستبدل البيانات'); }
    else localStorage.setItem(DBKEY,raw);
    db=staged; _eng=null; _acc=null; snap=recs();
    commitVersions(versions);
    st.privateSales=company;st.privateRev=mode.revision;st.lastPull=null;pullNeedsWrite=false;
    try{localStorage.setItem('daftar_rep_name',mode.name);}catch(e){/* scope is server-enforced */}
    if(!saveSt()) throw new Error('تعذّر حفظ حالة خصوصية نقطة البيع');
    $('#coName').textContent=db.settings.company;
    return changed;
  }
  async function pull() {
    versionScope();
    const mode=await privacyMode();
    if(mode.enabled) return pullPrivate(mode);
    const versions={};
    const leavingPrivacy=!!(st.privateSales||db.__salesProjection);
    if(leavingPrivacy) st.lastPull=null;
    let changed = false, first = true, since = st.lastPull, newest = st.lastPull, remoteSeq = null, cursor=null;
    // تنزيل كامل بموبايل المندوب: منعرف شو الحسابات اللي بالسحابة (الباقي ضافه هو وما وصل للمدير)
    const seen = !since && !st.coll && typeof isSeller === 'function' && isSeller() ? new Set() : null;
    // محصّل الديون: كل فترة تنزيل كامل، ويلي ما عاد يوصلنا (زبون انشال منه، فاتورة انتقلت لزبون تاني) بينمسح من عنده
    const all = !since && (st.coll || leavingPrivacy) ? new Set() : null;
    for (;;) {
      let q = '/rest/v1/records?company_id=eq.'+encodeURIComponent(st.company)+'&select=kind,id,data,deleted,updated_at&order=updated_at.asc,kind.asc,id.asc&limit=1000';
      if(cursor) {
        // A timestamp alone can skip rows sharing the last page's timestamp.
        const literal=v=>'"'+String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
        const t=literal(cursor.updated_at),k=literal(cursor.kind),i=literal(cursor.id);
        q+='&or='+encodeURIComponent('(updated_at.gt.'+t+',and(updated_at.eq.'+t+',kind.gt.'+k+'),and(updated_at.eq.'+t+',kind.eq.'+k+',id.gt.'+i+'))');
      } else if(since && Number.isFinite(Date.parse(since))) {
        q+='&updated_at=gt.'+encodeURIComponent(new Date(Date.parse(since)-10000).toISOString());
      }
      const rows = await http(q);
      if (window.__savingDocument) { pullNeedsWrite = pullNeedsWrite || changed; throw new Error('تأجل التنزيل إلى ما بعد حفظ المستند'); }
      for (const r of rows) {
        if (r.kind === 'seq') remoteSeq = r.data;
        if (seen && r.kind === 'accounts' && !r.deleted) seen.add(r.id);
        if (all && !r.deleted && r.data) all.add(r.kind + '/' + r.id);
        if (apply(r)) changed = true;
        collectVersion(versions,r);
        since = r.updated_at;
        if (!newest || new Date(r.updated_at) > new Date(newest)) newest = r.updated_at;
      }
      first=false;
      if(rows.length<1000) break;
      const next=rows[rows.length-1];
      if(cursor && next.updated_at===cursor.updated_at && next.kind===cursor.kind && next.id===cursor.id)
        throw new Error('توقف مؤشر التنزيل — لم تُعتمد مزامنة ناقصة');
      cursor=next;
    }
    if (all) {
      for (const k of KINDS) {
        const arr = db[k] || [], keep = arr.filter(x => all.has(k + '/' + x.id) || st.dirty[k + '/' + x.id]);
        if (keep.length !== arr.length) { const ids=new Set(keep.map(x=>x.id));noteRemovedDocuments(arr.filter(d=>!ids.has(d.id)).map(d=>({kind:k,d})));db[k] = keep; changed = true; }
      }
      st.collFullAt = Date.now();
    }
    // الزباين/الموردين اللي ضافهن المندوب (مش بالسحابة) بينشالوا، وفواتيره وسنداته عليهن بتصير على «زبون عام»
    if (seen && seen.has('customers')) {
      const loc = db.accounts.filter(a => !seen.has(a.id) && !a.group && a.id !== 'walkin' && !a.walkin && (isUnder(a.id, 'customers') || isUnder(a.id, 'suppliers')));
      if (loc.length) {
        const gone = new Set(loc.map(a => a.id));
        db.accounts = db.accounts.filter(a => !gone.has(a.id)); _acc = null;
        const wk = ensureWalkin();
        if (wk) {
          db.invoices.forEach(i => { if (gone.has(i.party)) { i.party = wk.id; st.dirty['invoices/' + i.id] = 1; } });
          db.vouchers.forEach(v => { if (gone.has(v.acc)) { v.acc = wk.id; st.dirty['vouchers/' + v.id] = 1; } });
        }
        changed = true;
      }
    }
    if (rejected) { console.warn('daftar: rejected', rejected, 'invalid records from cloud'); rejected = 0; }
    if(leavingPrivacy && db.__salesProjection) { delete db.__salesProjection; changed=true; }
    if (changed || pullNeedsWrite) {
      pullNeedsWrite = true;
      _eng = null; _acc = null;
      const j = JSON.stringify(db);
      if (window.Store) { if (!(await Store.write(j))) throw new Error('لم يُحفظ التنزيل محلياً — ستُعاد المحاولة'); }
      else localStorage.setItem(DBKEY, j);
      pullNeedsWrite = false;
      $('#coName').textContent = db.settings.company;
    }
    commitVersions(versions);
    st.lastPull = newest;
    if(leavingPrivacy) { st.privateSales=null; st.privateRev=null; }
    snap = recs();
    if (remoteSeq && Object.keys(db.seq).some(x => (remoteSeq[x] || 0) < db.seq[x])) st.dirty['seq/main'] = 1;
    if(!saveSt()) throw new Error('تعذّر حفظ حالة تنزيل المستندات');
    return changed;
  }
  /* ---------- موبايل نقطة البيع خسر جلسته ----------
     حسابه انعمل لحاله وما إله كلمة سر يعرفها حدا، فما فيه «يسجّل دخول». منعمله حساب جديد ومنبعت طلب تفعيل للمدير،
     وبلا ما نمسح شي: بيكمّل بيع، وأول ما المدير يفعّله بترتفع كل المبيعات */
  async function relink(manual) {
    busy = true; pill();
    try {
      await posJoin(st.posReq.company, st.posReq.name);
      st.relink = 1; saveSt();
      toast('🔄 هذا الجهاز بحاجة إلى إعادة التفعيل — أُرسل طلب إلى المدير، ومبيعاتك محفوظة', 1);
    } catch (e) { lastErr = e.message; if (manual) toast(e.message, 1); }
    busy = false; pill();
  }
  /* ---------- مبيعات ما ارتفعت على موبايل انوقف ----------
     قبل ما نمسح بيانات الشركة من موبايل مندوب انوقف: الفواتير والسندات يلي لسا ما ارتفعت منحفظها لحالها
     (بلا أسعار ولا أرصدة) — بترتفع لحالها إذا المدير رجع فعّله، أو بيبعتها للمدير بالواتساب */
  const STASH = 'daftar_stash';
  function makeStash() {
    const docs = [], names = {};
    for (const k of Object.keys(st.dirty)) {
      const m = /^(invoices|vouchers)\/(.+)$/.exec(k); if (!m) continue;
      const d = db[m[1]].find(x => x.id === m[2]); if (d) docs.push({ kind: m[1], ...d });
    }
    if (!docs.length) return null;
    docs.forEach(d => {
      [d.party, d.acc].forEach(id => { const a = id && db.accounts.find(x => x.id === id); if (a) names[id] = a.name; });
      (d.lines || []).forEach(l => { const it = db.items.find(x => x.id === l.item); if (it) names[l.item] = it.name; });
    });
    return { company: st.company, gen: (st.genCompany === st.company && st.gen) || 0, at: Date.now(), docs, names, cur: db.settings.currency || 'ل.س', fx: db.settings.currency2 || '$' };
  }
  const readStash = () => { try { return JSON.parse(localStorage.getItem(STASH) || 'null'); } catch (e) { return null; } };
  function keepStash(x) {
    if (!x) return;
    const old = readStash();
    if (old && old.company !== x.company) throw new Error('توجد عمليات محفوظة لشركة أخرى — لا يمكن استبدالها');
    if (old && old.company === x.company) { const ids = new Set(x.docs.map(d => d.kind + '/' + d.id)); x.docs.push(...old.docs.filter(d => !ids.has(d.kind + '/' + d.id))); Object.assign(x.names, old.names); }
    // If preservation fails, callers must not clear the original database.
    localStorage.setItem(STASH, JSON.stringify(x));
  }
  /* ---------- محصّل الديون: موبايل بيشوف زباين محدّدين بس ----------
     المدير بيختار الزباين، والسيرفر ما بيبعت لهالموبايل إلا داتاهن. إذا تغيّرت القائمة (أو صار/ما عاد محصّل)
     منمسح بيانات الشركة من الموبايل ومننزّل من جديد — يلي لسا ما ارتفع من سنداته بيضل */
  async function collCheck() {
    let row = null;
    try {
      const l = await http('/rest/v1/collectors?select=name,accounts&company_id=eq.' + encodeURIComponent(st.company) + '&user_id=eq.' + encodeURIComponent(st.session.uid || ''));
      if (window.__savingDocument) return false;
      row = Array.isArray(l) && l[0] ? { name: String(l[0].name || ''), accounts: (Array.isArray(l[0].accounts) ? l[0].accounts : []).map(String).sort() } : null;
    } catch (e) { if (e.status === 404 || /collectors|Could not find|does not exist|جداول قاعدة البيانات/i.test(e.message)) return false; else throw e; } // الجدول لسا ما انعمل: مندوب عادي
    const sig = row ? JSON.stringify(row) : '';
    if (sig === (st.collSig || '')) return false;
    const was = !!st.collSig;
    st.collSig = sig; st.coll = row; st.collFullAt = 0; st.lastPull = null;
    if (row) { try { localStorage.setItem('daftar_rep_name', row.name); } catch (e) { /* */ } }
    // فواتير لسا ما ارتفعت (المحصّل ما بيقدر يرفع فواتير): ما بتضيع — بتروح للمدير متل «تعديل ما انقبل» وهو بيقرّر
    if (row) db.invoices.filter(i => st.dirty['invoices/' + i.id]).forEach(i => queueReject({ kind: 'invoices', id: i.id, data: JSON.parse(JSON.stringify(i)), deleted: false }));
    // منمسح كل شي إلا السندات يلي لسا ما ارتفعت (والترقيم)
    const keep = db.vouchers.filter(v => st.dirty['vouchers/' + v.id]);
    Object.keys(st.dirty).forEach(k => { if (!/^(vouchers|seq)\//.test(k)) delete st.dirty[k]; });
    db = { ...seed(), accounts: [], items: [], groups: [], invoices: [], vouchers: keep, entries: [], transfers: [], seq: db.seq || {} };
    _eng = null; _acc = null; snap = recs();
    try { const j = JSON.stringify(db); if (window.Store) Store.write(j); else localStorage.setItem(DBKEY, j); } catch (e) { /* */ }
    saveSt();
    await sendRejects();
    if (typeof applySellerUI === 'function') applySellerUI();
    toast(row ? (was ? '💰 غيّر المدير قائمة زبائنك — جارٍ تنزيل القائمة الجديدة' : '💰 أصبح هذا الجهاز مخصصاً لتحصيل الديون — جارٍ تنزيل زبائنك') : '✓ عاد هذا الجهاز نقطة بيع عادية', 0);
    return true;
  }
  // Resolve the approved representative from the authenticated user ID, not a
  // stale device label or a QR parameter. Keep existing financial records intact.
  async function syncRepIdentity() {
    if (!linked() || st.owner || !st.session?.uid) return false;
    const company = st.company, uid = st.session.uid;
    let name;
    if (st.coll) {
      name = String(st.coll.name || '').trim();
    } else {
      const rows = await http('/rest/v1/pos_requests?select=user_id,name,approved&company_id=eq.' +
        encodeURIComponent(company) + '&user_id=eq.' + encodeURIComponent(uid) + '&approved=eq.true');
      if (!Array.isArray(rows)) throw new Error('تعذّر التحقق من هوية المندوب');
      const own = rows.filter(r => r.user_id === uid && r.approved === true);
      if (own.length > 1) throw new Error('هوية المندوب غير فريدة');
      name = own.length ? String(own[0].name || '').trim() : String(st.session?.email || '');
    }
    if (st.owner || st.company !== company || st.session?.uid !== uid) throw new Error('تغيّرت جلسة الدخول');
    if (!name) throw new Error('هوية المندوب غير مؤكدة');
    const key = 'daftar_rep_name';
    if (localStorage.getItem(key) === name) return false;
    localStorage.setItem(key, name);
    return true;
  }
  /* ---------- جيل الاستعادة: بعد استعادة طارئة، المعلّق القديم بينعزل وما بيرتفع لحاله ---------- */
  const QUAR = 'daftar_restore_quarantine';
  const readQuarantine = () => { try { return JSON.parse(localStorage.getItem(QUAR) || '[]'); } catch (e) { return []; } };
  // null = الخادم لسا بلا ترحيل R8.3
  async function genFetch(company) {
    try {
      const g = await http('/rest/v1/rpc/restore_generation', { method: 'POST', body: JSON.stringify({ p_company: company }) });
      return Number.isSafeInteger(g) && g >= 0 ? g : null;
    }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  function quarantine(from, to) {
    const cur = recs();
    const docs = Object.keys(st.dirty).filter(k => !k.startsWith('seq/')).map(k => ({ key: k, data: cur[k] ? JSON.parse(cur[k]) : null }));
    const rejected = (st.rejQ || []).filter(x => x.company === st.company);
    if (docs.length || rejected.length) {
      const all = readQuarantine();
      all.push({ company: st.company, user: st.session?.uid, at: Date.now(), from, to, docs, rejected });
      // إذا ما انحفظت النسخة المعزولة: ما منمسح شي
      localStorage.setItem(QUAR, JSON.stringify(all));
    }
    for (const { key } of docs) {
      const i = key.indexOf('/'), kind = key.slice(0, i), id = key.slice(i + 1);
      if (KINDS.includes(kind)) db[kind] = db[kind].filter(x => x.id !== id);
      delete versionScope()[key];
    }
    st.dirty = {}; st.rejQ = (st.rejQ || []).filter(x => x.company !== st.company);
    st.docConflict = null; st.lastPull = null; st.privateRev = null; st.collFullAt = 0; st.fullPush1 = 1;
  }
  async function applyGeneration() {
    const company = st.company, g = await genFetch(company);
    if (g === null || st.company !== company) return false;
    const known = st.genCompany === company ? st.gen : null;
    if (known === g) return false;
    const changed = known !== null || g !== 0;
    if (changed) {
      quarantine(known, g);
      snap = recs();
      const j = JSON.stringify(db);
      if (window.Store) { if (!(await Store.write(j))) throw new Error('تعذّر حفظ البيانات بعد الاستعادة'); } else localStorage.setItem(DBKEY, j);
      _eng = null; _acc = null;
    }
    st.gen = g; st.genCompany = company;
    if (!saveSt()) throw new Error('تعذّر حفظ جيل الاستعادة على الجهاز');
    return changed;
  }
  function quarantineBar() {
    let bar = document.getElementById('quarantineBar');
    const list = linked() ? readQuarantine().filter(x => x.company === st.company && x.user === st.session?.uid && !x.seen) : [];
    if (!list.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'quarantineBar'; bar.setAttribute('role', 'alert');
      bar.style.cssText = 'padding:12px;border:2px solid #b91c1c;background:#fef2f2;color:#7f1d1d';
      bar.innerHTML = '<p data-msg></p><button type="button" class="btn" data-a="dl">⬇️ تنزيل العمليات المعزولة</button> <button type="button" class="btn" data-a="ok">اطلعت</button>';
      bar.onclick = e => {
        const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
        const all = readQuarantine(), mine = all.filter(x => x.company === st.company && x.user === st.session?.uid);
        if (a === 'dl') {
          const url = URL.createObjectURL(new Blob([JSON.stringify(mine, null, 1)], { type: 'application/json' }));
          const l = document.createElement('a'); l.href = url; l.download = 'alnoor-quarantined-' + Date.now() + '.json';
          document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); return;
        }
        mine.forEach(x => { x.seen = Date.now(); }); // بتضل محفوظة
        localStorage.setItem(QUAR, JSON.stringify(all)); quarantineBar();
      };
      document.body.prepend(bar);
    }
    const n = list.reduce((z, x) => z + x.docs.filter(d => /^(invoices|vouchers|transfers|entries)\//.test(d.key)).length + x.rejected.length, 0);
    bar.querySelector('[data-msg]').textContent = '⚠️ استعاد المدير بيانات الشركة. ' + n + ' مستند لم يكن قد رُفع من هذا الجهاز عُزل ولم يُرفع. نزّله وراجعه مع المدير قبل إعادة إدخاله.';
  }
  // R8.4: only server-created snapshot IDs are accepted; never send ledger JSON.
  const verifiedScope = () => linked() && st.owner && st.session?.uid ? st.company + '/' + st.session.uid : null;
  const verifiedRequest = () => { const k = verifiedScope(); return k ? st.verifiedRestoreRequests?.[k] || null : null; };
  function requireVerifiedOwner() {
    const scope = verifiedScope();
    if (!scope) throw new Error('الاستعادة الموثوقة لمالك الشركة فقط');
    if (!navigator.onLine) throw new Error('يلزم اتصال بالإنترنت');
    return { company: st.company, scope };
  }
  function checkVerifiedScope(scope) {
    if (verifiedScope() !== scope) throw new Error('تغيّرت الشركة أو جلسة الدخول');
  }
  const verifiedRpc = (name, args) => http('/rest/v1/rpc/' + name, {method:'POST',body:JSON.stringify(args)});
  async function verifiedSnapshotList() {
    const {company,scope}=requireVerifiedOwner();
    const rows=await verifiedRpc('list_verified_restore_snapshots',{p_company:company});
    checkVerifiedScope(scope);
    if (!Array.isArray(rows) || rows.some(r=>!Number.isSafeInteger(r.id)||r.id<=0||!Number.isSafeInteger(r.record_count)||r.record_count<1)) throw new Error('استجابة النسخ الموثوقة غير صالحة');
    return rows;
  }
  async function captureVerifiedSnapshot() {
    const {company,scope}=requireVerifiedOwner();
    if (verifiedRequest()) throw new Error('أكمل طلب الاستعادة المعلق أولاً');
    if (busy || window.__savingDocument || window.__tabInactive) throw new Error('انتظر اكتمال العملية الحالية');
    await sync(true);
    checkVerifiedScope(scope);
    if (busy || pending() || st.docConflict || st.cloudAcceptance || lastErr) throw new Error('أكمل المزامنة والمراجعة أولاً');
    const id=await verifiedRpc('capture_verified_restore_snapshot',{p_company:company});
    checkVerifiedScope(scope);
    if (!Number.isSafeInteger(id)||id<=0) throw new Error('لم يؤكد الخادم إنشاء النسخة');
    return id;
  }
  // Persist the request before the network call. On lost response, retry the same UUID.
  let verifiedRestoreBusy=false;
  async function restoreVerifiedSnapshot(id) {
    const {company,scope}=requireVerifiedOwner();
    if (verifiedRestoreBusy || busy || window.__savingDocument || window.__tabInactive) throw new Error('انتظر اكتمال العملية الحالية');
    let req=verifiedRequest();
    if (req && id!=null && req.p_snapshot_id!==id) throw new Error('أكمل طلب الاستعادة المعلق أولاً');
    if (!req && (!Number.isSafeInteger(id)||id<=0)) throw new Error('اختر نسخة موثوقة');
    verifiedRestoreBusy=true;
    try {
      if (!req) {
        await sync(true);
        checkVerifiedScope(scope);
        if (busy || pending() || st.docConflict || st.cloudAcceptance || lastErr) throw new Error('أكمل المزامنة والمراجعة على هذا الجهاز أولاً');
        const g=await genFetch(company);
        checkVerifiedScope(scope);
        if (g===null) throw new Error('الاستعادة موقوفة حتى تحديث الخادم');
        if (st.genCompany!==company || st.gen!==g || pending() || busy) throw new Error('تغير جيل البيانات — زامن وأعد المحاولة');
        const typed=prompt('⚠️ استعادة طارئة: سيعود الدفتر للنسخة المحددة، وتُعزل العمليات القديمة. اكتب اسم الشركة: '+st.companyName);
        if (typed===null) return false;
        if (typed.trim()!==st.companyName) throw new Error('اسم الشركة غير مطابق');
        const reason=prompt('سبب الاستعادة (5 أحرف على الأقل):');
        if (reason===null) return false;
        if (reason.trim().length<5) throw new Error('اكتب سبب الاستعادة');
        window.__savingDocument=true;
        if (!(await snapshotPre())) throw new Error('تعذّر حفظ نسخة الإنقاذ');
        checkVerifiedScope(scope);
        if (pending() || busy || st.docConflict || st.cloudAcceptance) throw new Error('توجد عمليات معلقة');
        req={p_company:company,p_snapshot_id:id,p_expected_generation:g,p_request_id:crypto.randomUUID(),p_confirm_name:typed.trim(),p_reason:reason.trim()};
        st.verifiedRestoreRequests=st.verifiedRestoreRequests||{};
        st.verifiedRestoreRequests[scope]=req;
        if(!saveSt()){delete st.verifiedRestoreRequests[scope];throw new Error('تعذّر حفظ طلب الاستعادة — لم يُرسل');}
      }
      window.__savingDocument=true;
      const result=await verifiedRpc('restore_verified_snapshot',req);
      checkVerifiedScope(scope);
      if(result?.generation!==req.p_expected_generation+1) throw new Error('لم يؤكد الخادم نتيجة الاستعادة — أعد الطلب نفسه');
      delete st.verifiedRestoreRequests[scope];
      if(!saveSt()){st.verifiedRestoreRequests[scope]=req;throw new Error('تعذّر حفظ التأكيد — أعد الطلب نفسه');}
      // Do not relabel old queued operations: normal generation reconciliation must run first.
      window.__savingDocument=false;
      await sync(true);
      checkVerifiedScope(scope);
      if(lastErr || st.genCompany!==company || st.gen<result.generation || busy) throw new Error('تمت الاستعادة على الخادم؛ يلزم إكمال المزامنة قبل اعتماد الدفتر المحلي');
      return true;
    } catch(e) {
      // A definitive generation conflict cannot have committed this request (the
      // server checks the persisted request UUID before the generation).
      if(verifiedScope()===scope && e.status===400 && /ALNOOR_RESTORE_GENERATION|ALNOOR_VERIFIED_SNAPSHOT_REQUIRED/.test(e.message) && verifiedRequest()){
        const keep=verifiedRequest(); delete st.verifiedRestoreRequests[scope];
        if(!saveSt())st.verifiedRestoreRequests[scope]=keep;
      }
      throw e;
    } finally {window.__savingDocument=false;verifiedRestoreBusy=false; pill();}
  }
  async function sync(manual) {
    if (verifiedRequest()) { if(manual) toast('أكمل طلب الاستعادة المعلق أولاً',1); return; }
    versionScope();
    if (busy || mfaBusy || window.__tabInactive || window.__savingDocument) return; // تبويب تاني هو الشغّال أو مستند قيد الحفظ
    if (configured() && !st.session && st.company && !st.owner && st.posReq && navigator.onLine) await relink(manual);
    if (!linked() || busy) return;
    if (!navigator.onLine) { lastErr = 'offline'; pill(); if (manual) toast('لا يوجد اتصال بالإنترنت — التغييرات محفوظة على الجهاز', 1); return; }
    // مرة وحدة على موبايل صاحب الشركة: رفع كل البيانات (يلي تعدّلت وقت كان تسجيل الدخول منتهي وما ارتفعت)
    if(st.owner && (st.privateSales || db.__salesProjection)) { lastErr='يجب إعادة فتح الشركة بحساب المدير قبل المزامنة'; pill(); return; }
    if (st.owner && !st.fullPush1) { markAllDirty(); st.fullPush1 = 1; saveSt(); }
    busy = true; pill();
    try {
      // موبايل مندوب: إذا المدير وقّفه (ما عاد عضو بالشركة) منمسح بيانات الشركة من الموبايل كلها
      if (!st.owner) {
        const l = await http('/rest/v1/companies?select=id&id=eq.' + encodeURIComponent(st.company));
        if (window.__savingDocument) { busy = false; pill(); schedule(500); return; }
        const member = Array.isArray(l) && l.length > 0;
        if (member && st.relink) { st.relink = 0; st.lastPull = null; saveSt(); toast('✓ أُعيد تفعيل هذا الجهاز — جارٍ رفع المبيعات'); }
        if (Array.isArray(l) && !member) {
          if (st.relink) {
            // لسا بانتظار تفعيل المدير؟ ما منرفع ولا منمسح شي
            const r = await http('/rest/v1/pos_requests?select=approved&company_id=eq.' + encodeURIComponent(st.company)).catch(() => [{}]);
            if (Array.isArray(r) && r.length) { busy = false; pill(); return; }
          }
          // انوقف (أو المدير رفض إعادة التفعيل): منحفظ يلي ما ارتفع، ومنمسح باقي بيانات الشركة
          const x = makeStash(); keepStash(x);
          Object.assign(st, { company: null, companyName: null, paidUntil: null, admin: false, lastPull: null, lastSync: null, dirty: {}, res: {}, relink: 0, coll: null, collSig: '' }); saveSt();
          if (typeof wipeLocalData === 'function') await wipeLocalData(true);
          busy = false; pill(); route();
          toast(x ? `⛔ أوقف المدير هذا الجهاز — يوجد ${x.docs.length} فاتورة/سند لم تصل إلى المدير، وهي محفوظة على الجهاز` : '⛔ أوقف المدير هذا الجهاز — حُذفت بيانات الشركة منه', 1);
          return;
        }
      }
      await subCheck();
      const restored = await applyGeneration();
      // Validate the signed-in representative before uploading. Existing queued
      // financial documents must never be silently relabelled.
      let identityChanged = !st.owner && await syncRepIdentity();
      if (window.__savingDocument) { busy = false; pill(); schedule(500); return; }
      await push();
      if (window.__savingDocument) { busy = false; pill(); schedule(500); return; }
      let forcePull = false;
      if (!st.owner) forcePull = await collCheck();
      // Collector status may have changed; recheck only when that happens.
      if (forcePull && !st.owner) identityChanged = (await syncRepIdentity()) || identityChanged;
      if (restored) forcePull = true;
      if (st.coll && (forcePull || !st.collFullAt || Date.now() - st.collFullAt > 6e5 || manual)) st.lastPull = null;
      // وإنت جوّا فاتورة أو قيد (أو نافذة مفتوحة) منرفع شغلك بس وما منلمس شي — منكمّل التنزيل لما تطلع
      let changed = false;
      if (manual || forcePull || !editingNow()) { changed = await pull() || forcePull; pullLater = false; await fixDupNumbers(); }
      else pullLater = true;
      st.lastSync = Date.now(); lastErr = ''; saveSt();
      if (forcePull) { const d = $('#dlg'); if (d.open) d.close(); route(); } // صار/ما عاد محصّل: شاشة جديدة
      else if (changed || identityChanged) refreshView();
      if (st.owner) { posNotify(); rejFetch(); repSeenFetch(); if (typeof waOutboxBar === 'function') waOutboxBar(); if (!pullLater) cloudBackup(); } // النسخة بعد ما ننزّل كل شي (مش وإنت جوّا فاتورة)
      if (manual) toast('تمت المزامنة ✓');
    } catch (e) {
      lastErr = e.message;
      if (manual) toast('فشلت المزامنة: ' + e.message, 1);
    }
    busy = false; pill();
  }
  /* ---------- الاشتراك: تجربة شهر، وبعدها للقراءة بس (السيرفر هو يلي بيقرّر) ---------- */
  const expired = () => !!(configured() && st.company && st.paidUntil && Date.parse(st.paidUntil) <= Date.now());
  async function subCheck() {
    const was = expired();
    try {
      const l = await http('/rest/v1/companies?select=paid_until&id=eq.' + encodeURIComponent(st.company));
      if (Array.isArray(l) && l.length) { st.paidUntil = l[0].paid_until || null; saveSt(); }
    } catch (e) { /* قاعدة البيانات لسا بلا الاشتراكات */ }
    if (st.owner) { try { st.admin = (await http('/rest/v1/rpc/is_app_admin', { method: 'POST', body: '{}' })) === true; saveSt(); } catch (e) { st.admin = false; } }
    if (typeof subBar === 'function') subBar();
    if (was && !expired()) toast('✅ تم تفعيل الاشتراك — عاد الحفظ للعمل');
  }
  // لوحة صاحب البرنامج
  const adminList = () => http('/rest/v1/rpc/admin_companies', { method: 'POST', body: '{}' });
  const adminSet = (id, until) => http('/rest/v1/rpc/admin_set_until', { method: 'POST', body: JSON.stringify({ p_company: id, p_until: until }) });
  const editingNow = () => $('#dlg').open || /^#\/(invoice|entry|voucher)\//.test(location.hash);
  let pullLater = false;
  function schedule(ms) { clearTimeout(debounce); debounce = setTimeout(() => sync(), ms); }
  function refreshView() {
    const h = location.hash;
    const editing = $('#dlg').open || /^#\/(invoice|entry|voucher)\//.test(h) || /^#\/settings/.test(h);
    if (editing) toast('☁️ وصلت تحديثات من جهاز آخر');
    else route();
  }

  /* ---------- مؤشر الحالة ---------- */
  // زر المزامنة بالرئيسية: بيبيّن الحالة وكم تغيير لسا ما انرفع
  function homeBtn() {
    const b = document.getElementById('homeSync'); if (!b) return;
    const n = pending();
    if (!linked()) { b.textContent = '🔄 مزامنة (غير مفعّلة)'; b.className = 'btn sync-btn'; return; }
    b.disabled = busy;
    if (busy) { b.textContent = '⏳ جارٍ المزامنة…'; b.className = 'btn sync-btn'; }
    else if (!navigator.onLine || lastErr === 'offline') { b.textContent = `📴 بدون إنترنت — مزامنة عند الاتصال${n ? ` (${n} محفوظ)` : ''}`; b.className = 'btn pri sync-btn warn'; }
    else if (n) { b.textContent = `🔄 مزامنة الآن — ${n} تغيير لم يُرفع بعد`; b.className = 'btn pri sync-btn warn'; }
    else if (lastErr && lastErr !== 'offline') { b.textContent = '⚠️ فشلت آخر مزامنة — اضغط لإعادة المحاولة'; b.className = 'btn pri sync-btn bad'; }
    else { b.textContent = `🔄 مزامنة الآن${st.lastSync ? ' — آخر مزامنة ' + ago(st.lastSync) : ''}`; b.className = 'btn sync-btn ok'; }
  }
  /* ---------- تنبيه: شغل ما ارتفع من أكتر من ساعة ----------
     إذا ضاع الموبايل وهو بلا نت، يلي ما ارتفع بيضيع — منبيّنه بوضوح حتى ينشغّل النت */
  const STALE = 36e5;
  function stale() {
    const docs = Object.keys(st.dirty).filter(k => /^(invoices|vouchers|transfers)\//.test(k));
    const t = Object.values(st.dirty).filter(v => v > 1);
    return { n: docs.length || Object.keys(st.dirty).length, docs: docs.length, oldest: t.length ? Math.min(...t) : 0 };
  }
  const agoH = ts => { const m = Math.round((Date.now() - ts) / 6e4); return m < 60 ? `${m} دقيقة` : m < 1440 ? `${Math.round(m / 60)} ساعة` : `${Math.round(m / 1440)} يوم`; };
  function staleBar() {
    let bar = document.getElementById('staleBar');
    const s = linked() && pending() ? stale() : null, show = s && s.oldest && Date.now() - s.oldest > STALE;
    if (!show) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'staleBar'; document.body.appendChild(bar);
      bar.onclick = e => { if (e.target.closest('[data-a=sync]')) sync(true); };
    }
    const seller = typeof isSeller === 'function' && isSeller(), off = !navigator.onLine || lastErr === 'offline';
    const what = s.docs ? `${s.docs} فاتورة/سند` : `${s.n} تغيير`;
    bar.innerHTML = `<b>⚠️ يوجد ${what} لم ${seller ? 'تصل إلى المدير' : 'تُرفع إلى السحابة'} منذ ${agoH(s.oldest)}</b><br><small>إذا فُقد الجهاز الآن فستضيع — ${off ? 'شغّل الإنترنت' : 'اضغط مزامنة'}</small><div><button class="btn pri" data-a="sync">🔄 مزامنة الآن</button></div>`;
  }
  // Explicit conflict review. Never refresh the base of an unsent edit automatically.
  function conflictStillCurrent(x) {
    return st.company===x.company && st.session?.uid===x.user &&
      st.docConflict?.company===x.company && st.docConflict?.kind===x.kind &&
      st.docConflict?.id===x.id && !!st.dirty[x.key] &&
      recs()[x.key]===x.local && docRevision(x.key)===x.base;
  }
  async function loadConflictReview() {
    const d=st.docConflict;
    if(!d || d.company!==st.company || !financialKind(d.kind) || !RX_ID.test(String(d.id||'')) ||
       !st.dirty[d.kind+'/'+d.id]) throw new Error('لا يوجد تعارض مستند قابل للمراجعة');
    const key=d.kind+'/'+d.id;
    const x={company:st.company,user:st.session?.uid,kind:d.kind,id:d.id,key,local:recs()[key],base:docRevision(key)};
    const rows=await http('/rest/v1/records?company_id=eq.'+encodeURIComponent(x.company)+'&kind=eq.'+encodeURIComponent(x.kind)+'&id=eq.'+encodeURIComponent(x.id)+'&select=kind,id,data,deleted,updated_at&limit=1');
    const r=Array.isArray(rows)&&rows.length===1?rows[0]:null;
    if(!conflictStillCurrent(x)) throw new Error('تغيّرت العملية أثناء المراجعة — افتحها من جديد');
    if(!r || r.kind!==x.kind || r.id!==x.id || typeof r.deleted!=='boolean' ||
       typeof r.updated_at!=='string' || !Number.isFinite(Date.parse(r.updated_at)))
      throw new Error('لا يمكن قراءة النسخة الحالية؛ بقي تعديلك محفوظاً. راجع المدير.');
    x.remote={data:r.data,deleted:r.deleted,updated_at:r.updated_at};
    return x;
  }
  // Special accounting links must never be silently rebased one document at a time.
  function specialConflictReview(x,ledger,owner){
    const l=x.local===undefined?null:JSON.parse(x.local),r=x.remote?.deleted?null:x.remote?.data;
    const special=d=>d&&(d.costPosting||d.returnOf||d.fxSettlement||d.cur==='fx'||['saleReturn','purchaseReturn'].includes(d.type));
    if(special(l)||special(r))return true;
    const linked=x.kind==='invoices'&&((ledger.invoices||[]).some(d=>d.returnOf===x.id)||(ledger.vouchers||[]).some(v=>v.fxSettlement?.invoiceId===x.id));
    if(linked)return true;
    // A representative cannot prove that all related receipts are visible under RLS.
    if(!owner&&(l?.pay==='credit'||r?.pay==='credit'||l?.inv||r?.inv||
      (x.kind==='invoices'&&(ledger.vouchers||[]).some(v=>v.inv===x.id))))return true;
    return false;
  }
  async function singleReviewAllowed(x){
    if(specialConflictReview(x,db,st.owner))throw Error('هذا التعارض يحتاج مراجعة محاسبية للمستندات المرتبطة؛ بقي تعديلك محفوظاً');
    if(st.owner&&await loadSaleGroup(x))throw Error('راجع الفاتورة وسنداتها معاً');
  }
  async function approveReviewedConflict(x) {
    if(busy || window.__savingDocument || window.__tabInactive || !conflictStillCurrent(x))
      throw new Error('تغيّرت العملية أو بدأت مزامنة — أعد المراجعة');
    await singleReviewAllowed(x);
    if(busy||window.__savingDocument||window.__tabInactive||!conflictStillCurrent(x))throw Error('تغيّرت العملية أثناء التحقق');
    const archive={...pendingExport(),reviewed:{kind:x.kind,id:x.id,remote:x.remote}};
    const key='alnoor-conflict:'+x.company+':'+x.id+':'+Date.now();
    const raw=JSON.stringify(archive);
    if(window.Store && Store.info().idb) {
      await Store.put(key,raw);
      if(await Store.get(key)!==raw) throw new Error('لم يتم تأكيد حفظ نسخة التعارض');
    } else {
      localStorage.setItem(key,raw);
      if(localStorage.getItem(key)!==raw) throw new Error('لم يتم تأكيد حفظ نسخة التعارض');
    }
    if(busy || window.__savingDocument || window.__tabInactive || !conflictStillCurrent(x))
      throw new Error('تغيّرت العملية بعد حفظ الأرشيف — أعد المراجعة');
    const old=versionScope()[x.key],oldArchive=st.lastConflictArchive;
    versionScope()[x.key]=x.remote.updated_at;
    st.lastConflictArchive={company:x.company,key};
    if(!saveSt()) {
      if(old===undefined) delete versionScope()[x.key]; else versionScope()[x.key]=old;
      st.lastConflictArchive=oldArchive;
      throw new Error('تعذّر حفظ قرار المراجعة — لم يُرفع التعديل');
    }
    return true;
  }
  // ALN-023 phase 1: a durable, replayable local decision for an isolated cash sale.
  // Linked documents are deliberately excluded until group review is implemented.
  function isolatedCloudChoice(x, ledger) {
    if(x.kind!=='invoices')return false;
    const local=x.local===undefined?null:JSON.parse(x.local),remote=x.remote.deleted?null:x.remote.data;
    const plain=d=>!d||(d.type==='sale'&&d.pay==='cash'&&!d.returnOf&&!d.costPosting);
    return !!(local||remote)&&plain(local)&&plain(remote)&&
      !(ledger.vouchers||[]).some(v=>v.inv===x.id||v.fxSettlement?.invoiceId===x.id)&&
      !(ledger.invoices||[]).some(d=>d.returnOf===x.id);
  }
  async function checkCloudChoice(x) {
    if(!st.owner||!isolatedCloudChoice(x,db))throw Error('قبول نسخة السحابة لهذه العملية يحتاج مراجعة المستندات المرتبطة');
    if(Object.keys(st.dirty).some(k=>financialKind(k.split('/')[0])&&k!==x.key&&!recs()[k]))
      throw Error('يوجد حذف محلي آخر؛ يجب مراجعته قبل قبول نسخة السحابة');
    const p='/rest/v1/records?company_id=eq.'+encodeURIComponent(x.company)+'&deleted=eq.false&select=id&limit=1';
    for(const filter of ['&kind=eq.vouchers&data->>inv=eq.','&kind=eq.vouchers&data->fxSettlement->>invoiceId=eq.','&kind=eq.invoices&data->>returnOf=eq.']) {
      const rows=await http(p+filter+encodeURIComponent(x.id));
      if(!Array.isArray(rows)||rows.length)throw Error('يوجد مستند مرتبط؛ لا يمكن قبول نسخة منفردة');
    }
    const current=await loadConflictReview();
    if(current.remote.updated_at!==x.remote.updated_at||current.local!==x.local||current.base!==x.base||!conflictStillCurrent(x))
      throw Error('تغيّرت النسخة أثناء المراجعة — افتحها من جديد');
  }
  function acceptedCloudData(x) {
    if(x.remote.deleted)return null;
    const d=cleanDoc(x.kind,x.remote.data,x.id);
    if(!d||d.stockOnly)throw Error('نسخة السحابة غير صالحة للمراجعة');
    return d;
  }
  async function finishCloudAcceptance() {
    const j=st.cloudAcceptance;
    if(!j)return false;
    if(j.company!==st.company||j.user!==st.session?.uid||!st.owner)
      throw Error('يوجد قرار مراجعة محفوظ لحساب آخر؛ لا يمكن مزامنة هذه العمليات');
    const members=j.members||[j],current=recs();
    if(!members.length||members.some(m=>!financialKind(m.kind)||m.key!==m.kind+'/'+m.id))throw Error('قرار مراجعة غير صالح');
    for(const m of members){
      const before=current[m.key]??null,after=m.data===null?null:JSON.stringify(m.data);
      if(before!==m.before&&before!==after)throw Error('تغيّر المستند بعد قرار المراجعة — نزّل نسخة إنقاذ وراجع المدير');
    }
    if(window.__tabInactive)throw Error('التبويب غير نشط');
    const priorLock=window.__savingDocument;
    window.__savingDocument=true;
    try{
      const staged=JSON.parse(JSON.stringify(db));
      for(const m of members){
        const arr=staged[m.kind],i=arr.findIndex(d=>d.id===m.id);
        if(m.data===null){if(i>=0)arr.splice(i,1);}
        else if(i>=0)arr[i]=m.data;else arr.push(m.data);
      }
      const raw=JSON.stringify(staged);
      if(window.Store){if(!(await Store.write(raw)))throw Error('تعذّر حفظ نسخة السحابة على الجهاز');}
      else localStorage.setItem(DBKEY,raw);
      db=staged;_eng=null;_acc=null;snap=recs();
      const oldDirty={...st.dirty},oldVersions={...versionScope()},oldConflict=st.docConflict,oldPull=st.lastPull,oldPrivate=st.privateRev,oldArchive=st.lastConflictArchive;
      for(const m of members){delete st.dirty[m.key];if(m.revision)versionScope()[m.key]=m.revision;else delete versionScope()[m.key];}
      st.docConflict=null;st.lastPull=null;st.privateRev=null;st.lastConflictArchive={company:j.company,key:j.archive};delete st.cloudAcceptance;
      if(!saveSt()){
        st.dirty=oldDirty;st.docVersions=oldVersions;st.docConflict=oldConflict;st.lastPull=oldPull;st.privateRev=oldPrivate;st.lastConflictArchive=oldArchive;st.cloudAcceptance=j;
        throw Error('لم يُحفظ قرار المراجعة؛ ستُعاد المحاولة قبل رفع أي عملية');
      }
      return true;
    }finally{window.__savingDocument=priorLock;}
  }
  async function acceptCloudConflict(x) {
    if(busy||window.__savingDocument||window.__tabInactive||st.cloudAcceptance||!conflictStillCurrent(x))
      throw Error('تغيّرت العملية أو بدأت مزامنة — أعد المراجعة');
    busy=true;window.__savingDocument=true;
    try{
      await checkCloudChoice(x);
      const data=acceptedCloudData(x);
      const key='alnoor-conflict:'+x.company+':'+x.id+':'+Date.now();
      const raw=JSON.stringify({...pendingExport(),reviewed:{kind:x.kind,id:x.id,remote:x.remote},decision:'accept-cloud'});
      if(window.Store&&Store.info().idb){await Store.put(key,raw);if(await Store.get(key)!==raw)throw Error('لم يتم تأكيد حفظ نسخة الإنقاذ');}
      else{localStorage.setItem(key,raw);if(localStorage.getItem(key)!==raw)throw Error('لم يتم تأكيد حفظ نسخة الإنقاذ');}
      if(!conflictStillCurrent(x)||window.__tabInactive)throw Error('تغيّرت العملية أثناء حفظ نسخة الإنقاذ');
      // Record the decision BEFORE replacing the ledger. A crash or failed metadata
      // save cannot turn the reviewed remote version into a new unsent local edit.
      st.cloudAcceptance={company:x.company,user:x.user,kind:x.kind,id:x.id,key:x.key,before:x.local??null,data,revision:x.remote.updated_at,archive:key};
      if(!saveSt()){delete st.cloudAcceptance;throw Error('تعذّر حفظ قرار المراجعة');}
      await finishCloudAcceptance();
    }finally{window.__savingDocument=false;busy=false;pill();}
  }
  // Ordinary base-currency sales and their original linked receipts only.
  function ordinarySaleGroup(root, members) {
    const inv=members.find(m=>m.kind==='invoices'&&m.id===root);
    if(!inv)return false;
    for(const side of ['local','cloud']){
      const get=m=>side==='local'?(m.local===undefined?null:JSON.parse(m.local)):m.remote?.deleted?null:m.remote?.data||null;
      const sale=get(inv), receipts=members.filter(m=>m.kind==='vouchers').map(get).filter(Boolean);
      if(!sale){if(receipts.length)return false;continue;}
      if(sale.type!=='sale'||sale.cur==='fx'||sale.returnOf||sale.costPosting||!['cash','credit'].includes(sale.pay))return false;
      if(receipts.length&&sale.pay!=='credit')return false;
      if(receipts.some(v=>v.type!=='receipt'||v.cur==='fx'||v.fxSettlement||v.inv!==root||v.acc!==sale.party||String(v.rep||'')!==String(sale.rep||'')||!(Number(v.amount)>0)))return false;
    }
    return true;
  }
  async function fetchReviewRecord(company,kind,id){
    const rows=await http('/rest/v1/records?company_id=eq.'+encodeURIComponent(company)+'&kind=eq.'+encodeURIComponent(kind)+'&id=eq.'+encodeURIComponent(id)+'&select=kind,id,data,deleted,updated_at&limit=2');
    if(!Array.isArray(rows)||rows.length>1)throw Error('تعذّر قراءة المستند المرتبط');
    if(!rows.length)return null;
    const r=rows[0];
    if(r.kind!==kind||r.id!==id||typeof r.deleted!=='boolean'||typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.updated_at))||(!r.deleted&&!cleanDoc(kind,r.data,id)))throw Error('بيانات المستند المرتبط غير صالحة');
    return {data:r.data,deleted:r.deleted,updated_at:r.updated_at};
  }
  async function loadSaleGroup(x){
    if(!st.owner)return null;
    const local=x.local===undefined?null:JSON.parse(x.local),remote=x.remote.deleted?null:x.remote.data;
    const root=x.kind==='invoices'?x.id:(local?.inv||remote?.inv);
    if(!root||!RX_ID.test(root))return null;
    if(x.kind==='vouchers'&&((local?.inv&&local.inv!==root)||(remote?.inv&&remote.inv!==root)))throw Error('تغيّر ارتباط السند؛ يلزم تدقيق مستقل');
    const company=x.company,current=recs();
    const prefix='/rest/v1/records?company_id=eq.'+encodeURIComponent(company)+'&deleted=eq.false&select=kind,id,data,deleted,updated_at&limit=101';
    const linked=await http(prefix+'&kind=eq.vouchers&data->>inv=eq.'+encodeURIComponent(root));
    if(!Array.isArray(linked)||linked.length>100||linked.some(r=>r.kind!=='vouchers'||r.data?.inv!==root||!RX_ID.test(String(r.id))))throw Error('تعذّر تحديد جميع السندات المرتبطة');
    const ids=new Set(linked.map(r=>r.id));
    for(const v of db.vouchers||[])if(v.inv===root)ids.add(v.id);
    if(x.kind==='vouchers')ids.add(x.id);
    const tombstones=Object.keys(st.dirty).filter(k=>k.startsWith('vouchers/')&&!current[k]);
    if(tombstones.length>100)throw Error('عمليات حذف كثيرة تحتاج مراجعة');
    for(const k of tombstones){
      const id=k.slice(9),r=await fetchReviewRecord(company,'vouchers',id);
      if(r?.data?.inv===root)ids.add(id);
      else if(!r||r.deleted)throw Error('يوجد سند محذوف لا يمكن التحقق من ارتباطه؛ راجعه أولاً');
    }
    if((db.invoices||[]).some(d=>d.returnOf===root)||(db.vouchers||[]).some(v=>v.fxSettlement?.invoiceId===root))throw Error('توجد مرتجعات أو تسويات صرف مرتبطة؛ يلزم تدقيق مستقل');
    for(const q of ['&kind=eq.invoices&data->>returnOf=eq.','&kind=eq.vouchers&data->fxSettlement->>invoiceId=eq.']){
      const rows=await http(prefix+q+encodeURIComponent(root));
      if(!Array.isArray(rows)||rows.length)throw Error('توجد مستندات مالية أخرى مرتبطة؛ يلزم تدقيق مستقل');
    }
    if(!ids.size)return null;
    const keys=['invoices/'+root,...[...ids].sort().map(id=>'vouchers/'+id)],members=[];
    for(const key of keys){
      const [kind,id]=key.split('/'),remote=await fetchReviewRecord(company,kind,id);
      const m={company,user:x.user,kind,id,key,local:current[key],base:docRevision(key),dirty:!!st.dirty[key],remote};
      if(!remote&&!m.local)throw Error('تعذّر التحقق من المستند المرتبط');
      members.push(m);
    }
    const primary=members.find(m=>m.key===x.key);
    if(!primary||!same(primary.remote,x.remote)||!conflictStillCurrent(x)||!groupLocalsCurrent(members))throw Error('تغيّرت المستندات أثناء المراجعة');
    if(!ordinarySaleGroup(root,members))throw Error('المجموعة تتطلب تدقيقاً محاسبياً خاصاً؛ بقيت كل العمليات محفوظة');
    return {root,members};
  }
  function groupLocalsCurrent(members){
    const current=recs();
    return members.every(m=>st.company===m.company&&st.session?.uid===m.user&&current[m.key]===m.local&&!!st.dirty[m.key]===m.dirty&&docRevision(m.key)===m.base);
  }
  function groupLocalRecords(group){
    const out=[];
    for(const m of group.members){
      const local=m.local===undefined?null:JSON.parse(m.local);
      const remote=m.remote&&!m.remote.deleted?cleanDoc(m.kind,m.remote.data,m.id):null;
      if(!m.dirty&&!same(local,remote))throw Error('توجد نسخة مرتبطة أحدث في السحابة؛ اقبل نسخة السحابة أو أعد المراجعة');
      if(!local&&!m.remote)continue;
      out.push({kind:m.kind,id:m.id,data:m.dirty?local:(local?m.remote.data:null),deleted:!local,expected_updated_at:m.remote?.updated_at||null});
    }
    return out;
  }
  async function resolveSaleGroup(x,group,acceptCloud){
    if(busy||window.__savingDocument||window.__tabInactive||st.cloudAcceptance||!conflictStillCurrent(x)||!groupLocalsCurrent(group.members))throw Error('تغيّرت المجموعة — أعد المراجعة');
    busy=true;window.__savingDocument=true;
    try{
      const latest=await loadSaleGroup(x);
      if(!latest||!same(latest,group))throw Error('تغيّرت النسخة السحابية أو ارتباط السندات — أعد المراجعة');
      const archive='alnoor-conflict:'+x.company+':'+x.id+':'+Date.now();
      const raw=JSON.stringify({...pendingExport(),reviewedGroup:group.members,decision:acceptCloud?'accept-cloud-group':'approve-local-group'});
      if(window.Store&&Store.info().idb){await Store.put(archive,raw);if(await Store.get(archive)!==raw)throw Error('لم يتم تأكيد حفظ نسخة الإنقاذ');}
      else{localStorage.setItem(archive,raw);if(localStorage.getItem(archive)!==raw)throw Error('لم يتم تأكيد حفظ نسخة الإنقاذ');}
      if(!conflictStillCurrent(x)||!groupLocalsCurrent(group.members)||window.__tabInactive)throw Error('تغيّرت المجموعة بعد حفظ نسخة الإنقاذ');
      if(acceptCloud){
        const members=group.members.map(m=>({kind:m.kind,id:m.id,key:m.key,before:m.local??null,data:m.remote&&!m.remote.deleted?cleanDoc(m.kind,m.remote.data,m.id):null,revision:m.remote?.updated_at||null}));
        if(members.some((m,i)=>group.members[i].remote&&!group.members[i].remote.deleted&&!m.data))throw Error('نسخة سحابية غير صالحة');
        st.cloudAcceptance={company:x.company,user:x.user,members,archive};
        if(!saveSt()){delete st.cloudAcceptance;throw Error('تعذّر حفظ قرار المراجعة');}
        await finishCloudAcceptance();
      }else{
        if(Object.keys(st.dirty).some(k=>!financialKind(k.split('/')[0])&&k!=='seq/main'))throw Error('توجد تغييرات مواد أو حسابات معلّقة؛ لا يمكن فصلها عن المستندات بأمان');
        const records=groupLocalRecords(group);
        const result=await http('/rest/v1/rpc/save_records_if_current',{method:'POST',body:JSON.stringify({p_company:x.company,p_records:records})});
        if(!groupLocalsCurrent(group.members)||window.__tabInactive)throw Error('تغيّرت المجموعة أثناء الحفظ؛ أعد المزامنة');
        if(result?.status==='conflict')throw Error('تغيّرت إحدى الوثائق على السحابة — لم يُحفظ أي جزء');
        if(result?.status!=='saved'||!Array.isArray(result.documents)||result.documents.length!==records.length)throw Error('لم يتم تأكيد حفظ المجموعة');
        const versions={};
        for(const r of result.documents){
          const k=r.kind+'/'+r.id;
          if(!records.some(m=>m.kind===r.kind&&m.id===r.id)||versions[k]||!['saved','unchanged'].includes(r.status)||typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.updated_at)))throw Error('رد تأكيد المجموعة غير صالح');
          versions[k]=r.updated_at;
        }
        const old={dirty:{...st.dirty},docVersions:{...versionScope()},docConflict:st.docConflict,lastConflictArchive:st.lastConflictArchive,lastPull:st.lastPull};
        commitVersions(versions);
        for(const m of group.members)delete st.dirty[m.key];
        st.docConflict=null;st.lastConflictArchive={company:x.company,key:archive};st.lastPull=null;
        if(!saveSt()){Object.assign(st,old);throw Error('لم يُحفظ تأكيد المجموعة؛ ستُعاد المحاولة دون تكرار');}
      }
    }finally{window.__savingDocument=false;busy=false;pill();}
  }
  function conflictDisplayRows(x, items) {
    const local=x.local===undefined?null:JSON.parse(x.local),remote=x.remote.deleted?null:x.remote.data;
    const value=(d,k)=>d?String(d[k]??'—'):'—';
    const rows=[['الحالة',remote?'موجود':'محذوف',local?'موجود':'محذوف']];
    for(const [k,label] of [['no','رقم المستند'],['date','التاريخ'],['pay','الدفع'],['party','حساب الطرف'],['cashAcc','الصندوق'],['discount','الحسم'],['addition','الإضافة'],['amount','مبلغ السند'],['note','ملاحظات']]){
      if(remote?.[k]===undefined&&local?.[k]===undefined)continue;
      rows.push([label,value(remote,k),value(local,k)]);
    }
    const names=new Map(items.map(i=>[i.id,i.name]));
    const lines=(d)=>{const a=new Map(),count=new Map();for(const l of d?.lines||[]){const n=(count.get(l.item)||0)+1;count.set(l.item,n);a.set(JSON.stringify([l.item,n]),{name:names.get(l.item)||l.item,qty:l.qty,price:l.price,n});}return a;};
    const r=lines(remote),l=lines(local);
    for(const k of new Set([...r.keys(),...l.keys()])){
      const a=r.get(k),b=l.get(k),d=a||b;
      rows.push([d.name+(d.n>1?' ('+d.n+')':'')+' — الكمية',String(a?.qty??'—'),String(b?.qty??'—')]);
      rows.push([d.name+(d.n>1?' ('+d.n+')':'')+' — السعر',String(a?.price??'—'),String(b?.price??'—')]);
    }
    return rows;
  }
  function showConflictReview() {
    if(st.cloudAcceptance)return toast('يوجد قرار مراجعة محفوظ؛ اضغط مزامنة لاستكماله قبل أي مراجعة جديدة',1);
    if(busy || window.__savingDocument || window.__tabInactive) return toast('انتظر انتهاء الحفظ أو المزامنة',1);
    loadConflictReview().then(async x=>{
      let group=null,blocked='';
      try{
        if(specialConflictReview(x,db,st.owner))throw Error('تحتاج هذه العملية إلى مراجعة محاسبية خاصة لجميع المستندات المرتبطة');
        group=await loadSaleGroup(x);
      }catch(e){blocked=e.message||'تعذّر التحقق من جميع المستندات المرتبطة';}
      if(!conflictStillCurrent(x)) throw new Error('تغيّرت العملية أثناء المراجعة');
      const dlg=document.createElement('dialog');dlg.style.cssText='max-width:min(760px,94vw);max-height:85vh;overflow:auto';
      const h=document.createElement('h3');h.textContent='مراجعة تعارض المستند';
      const note=document.createElement('p');note.textContent='قارن النسختين. اعتماد تعديلك سيستبدل المستند كاملاً (أو يحذفه إذا كان تعديلاً بالحذف)؛ لا يتم دمج الحقول تلقائياً. سيتم الاحتفاظ بنسخة إنقاذ.';
      dlg.append(h,note);
      const table=document.createElement('table');table.style.cssText='width:100%;table-layout:fixed;border-collapse:collapse;direction:rtl;font-size:13px';
      const addRow=(values,header=false)=>{const tr=document.createElement('tr');for(const v of values){const td=document.createElement(header?'th':'td');td.textContent=v;td.style.cssText='white-space:normal;overflow-wrap:anywhere;vertical-align:top;padding:6px;border:1px solid #ccc';tr.append(td);}if(!header&&values[1]!==values[2])tr.style.background='#fef3c7';table.append(tr);};
      addRow(['البيان','السحابة','تعديلي'],true);
      for(const m of group?group.members:[x]){
        if(group)addRow([m.kind==='invoices'?'الفاتورة':'سند القبض',m.id,m.id],true);
        for(const row of conflictDisplayRows({...m,remote:m.remote||{deleted:true,data:null}},db.items))addRow(row);
      }
      dlg.append(table);
      const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='التفاصيل التقنية الكاملة (اختياري)';details.append(summary);
      for(const [label,value] of [['نسخة السحابة الحالية',x.remote],['التعديل المحلي',x.local===undefined?{deleted:true}:JSON.parse(x.local)]]){
        const title=document.createElement('b');title.textContent=label;
        const pre=document.createElement('pre');pre.style.cssText='direction:ltr;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;background:#f3f4f6;padding:8px;color:#111827';pre.textContent=JSON.stringify(group?group.members.map(m=>({kind:m.kind,id:m.id,data:label==='نسخة السحابة الحالية'?m.remote:m.local===undefined?null:JSON.parse(m.local)})):value,null,2);details.append(title,pre);
      }
      dlg.append(details);
      const close=document.createElement('button');close.type='button';close.textContent='إغلاق دون تغيير';close.className='btn';close.onclick=()=>dlg.close();
      const approve=document.createElement('button');approve.type='button';approve.className='btn pri';approve.textContent=group?'اعتماد الفاتورة وسنداتها معاً':'اعتماد تعديلي بعد المراجعة';
      approve.onclick=async()=>{
        if(!confirm('هل راجعت النسختين وتريد اعتماد تعديلك كاملاً؟')) return;
        approve.disabled=true;
        try { if(group)await resolveSaleGroup(x,group,false);else await approveReviewedConflict(x);dlg.close();await sync(true); }
        catch(e){approve.disabled=false;toast(e.message,1);}
      };
      dlg.append(close);
      if(blocked){
        const warning=document.createElement('p');warning.textContent=blocked+' — لا تُستبدل أي بيانات. نزّل العمليات المعلّقة للاحتفاظ بها.';warning.style.cssText='color:#92400e;background:#fff7ed;padding:8px';
        const rescue=document.createElement('button');rescue.type='button';rescue.className='btn';rescue.textContent='تنزيل العمليات المعلّقة';rescue.onclick=exportPending;
        dlg.append(warning,rescue);
      }else dlg.append(approve);
      if(!blocked&&st.owner&&(group||isolatedCloudChoice(x,db))){
        const accept=document.createElement('button');accept.type='button';accept.className='btn';accept.textContent=group?'قبول نسخة السحابة للمجموعة':x.remote.deleted?'قبول الحذف من السحابة':'قبول نسخة السحابة';
        accept.onclick=async()=>{
          if(!confirm('سيتم حفظ نسخة إنقاذ من تعديلاتك واعتماد نسخة السحابة للمستندات المعروضة فقط. هل تريد المتابعة؟'))return;
          accept.disabled=true;approve.disabled=true;close.disabled=true;
          try{if(group)await resolveSaleGroup(x,group,true);else await acceptCloudConflict(x);dlg.close();await sync(true);refreshView();}
          catch(e){accept.disabled=false;approve.disabled=false;close.disabled=false;toast(e.message,1);}
        };dlg.append(accept);
      }
      dlg.addEventListener('close',()=>dlg.remove());document.body.appendChild(dlg);dlg.showModal();
    }).catch(e=>toast(e.message,1));
  }
  async function downloadConflictArchive() {
    const a=st.lastConflictArchive;
    if(!a || a.company!==st.company) return;
    try {
      const raw=(window.Store&&Store.info().idb)?await Store.get(a.key):localStorage.getItem(a.key);
      if(!raw) throw new Error('أرشيف التعارض غير متاح');
      const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='alnoor-conflict-review.json';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
    } catch(e){toast(e.message,1);}
  }
  function conflictBar() {
    let bar=document.getElementById('documentConflictBar');
    const active=st.docConflict && st.docConflict.company===st.company && pending();
    if(!active) {
      if(bar) bar.remove();
      let saved=document.getElementById('documentConflictArchive');
      if(st.lastConflictArchive?.company!==st.company || !linked()) {if(saved) saved.remove();return;}
      if(!saved) {
        saved=document.createElement('button');saved.id='documentConflictArchive';saved.type='button';saved.className='btn';
        saved.textContent='تنزيل آخر أرشيف تعارض';saved.onclick=downloadConflictArchive;document.body.prepend(saved);
      }
      return;
    }
    document.getElementById('documentConflictArchive')?.remove();
    if(!bar) {
      bar=document.createElement('div');bar.id='documentConflictBar';
      bar.style.cssText='padding:12px;border:2px solid #b45309;background:#fff7ed;color:#78350f;position:sticky;top:0;z-index:1000';
      const msg=document.createElement('p');msg.textContent='⚠️ تعارض في المزامنة. تعديلاتك محفوظة على هذا الجهاز ولم تُرفع. لا تستعد نسخة احتياطية ولا تمسح بيانات التطبيق قبل حفظ العمليات المعلقة.';
      const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='تنزيل العمليات المعلقة';b.onclick=exportPending;
      const review=document.createElement('button');review.type='button';review.className='btn pri';review.textContent='مراجعة النسختين';review.onclick=showConflictReview;
      bar.append(msg,b,review);document.body.prepend(bar);
    }
  }
  function pill() {
    staleBar();
    conflictBar();
    repRemovalBar();
    quarantineBar();
    const p = $('#syncPill'); if (!p) { homeBtn(); return; }
    if (!linked()) { p.hidden = true; homeBtn(); return; }
    p.hidden = false;
    const n = pending();
    let t, c = '';
    if (busy) t = '⏳ جاري المزامنة…';
    else if (!navigator.onLine || lastErr === 'offline') { t = `📴 بدون إنترنت${n ? ` — ${n} تغيير محفوظ` : ''}`; c = 'warn'; }
    else if (lastErr) { t = '⚠️ خطأ في المزامنة'; c = 'bad'; }
    else if (n) t = `⏳ ${n} تغيير بانتظار الرفع`;
    else { t = '☁️ متزامن'; c = 'ok'; }
    p.textContent = t; p.className = 'sync-pill ' + c; p.title = lastErr && lastErr !== 'offline' ? lastErr : '';
    homeBtn();
  }

  /* ---------- واجهة الإعدادات ---------- */
  const ago = ts => { if (!ts) return 'لم تتم بعد'; const s = Math.round((Date.now() - ts) / 1000); return s < 60 ? 'قبل لحظات' : s < 3600 ? `قبل ${Math.round(s / 60)} دقيقة` : new Date(ts).toLocaleString('ar-SY'); };

  function card(el, opt = {}) {
    if (!el) return;
    const rerender = () => card(el, opt);
    const wrap = html => { el.innerHTML = `<h3>☁️ المزامنة السحابية</h3>${html}`; };

    if (!configured()) {
      wrap(`<p class="muted">اربط التطبيق بمشروعك على Supabase لتصل لبياناتك من أي جهاز. انسخ القيمتين من: Project Settings ← API (أو Data API / API Keys).</p>
        ${fields([{ k: 'url', l: 'Project URL (رابط المشروع)', ph: 'https://xxxx.supabase.co', full: 1 }, { k: 'key', l: 'المفتاح العام (anon / publishable key)', full: 1 }], { url: st.url, key: st.key })}
        <div class="form-actions"><button class="btn pri" id="cSave">حفظ الربط</button></div>`);
      $('#cSave', el).onclick = () => {
        const url = $('[name=url]', el).value.trim(), key = $('[name=key]', el).value.trim();
        if (!/^https?:\/\/.+/.test(url) || key.length < 20) return toast('تأكد من الرابط والمفتاح', 1);
        st.url = url; st.key = key; saveSt(); rerender();
      };
      return;
    }

    if (!st.session) {
      wrap(`<p class="muted">سجّل الدخول أو أنشئ حساباً جديداً. كل الأجهزة التي تدخل بنفس الحساب ترى نفس البيانات.</p>
        ${fields([{ k: 'email', l: 'الإيميل', t: 'email' }, { k: 'password', l: 'كلمة السر (6 أحرف على الأقل)', t: 'password' }])}
        <div class="form-actions"><button class="btn pri" id="cIn">دخول</button><button class="btn" id="cUp">إنشاء حساب جديد</button><button class="btn" id="cReset">تغيير رابط المشروع</button></div>`);
      const creds = () => ({ email: $('[name=email]', el).value.trim(), password: $('[name=password]', el).value });
      const run = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message, 1); } btn.disabled = false; };
      $('#cIn', el).onclick = e => run(e.target, async () => {
        const c = creds(); const j=await passwordLogin(c.email,c.password); if(!setSession(j))throw Error('تعذّر حفظ جلسة الدخول');
        toast('تم تسجيل الدخول');
        // الشركة لسا محفوظة عالموبايل: منتأكد مين صاحبها (إذا المدير دخل بموبايل كان عليه نقطة بيع ← بيرجع دفتر كامل)
        if (st.company) {
          const l = await http('/rest/v1/companies?select=id,name,owner&id=eq.' + encodeURIComponent(st.company));
          if (!l || !l.length) Object.assign(st, { company: null, companyName: null, paidUntil: null, admin: false, owner: false, lastPull: null, coll: null, collSig: '' });
          else st.owner = l[0].owner === st.session.uid;
          saveSt();
          if (st.owner) { ownerHere(); return; }
        }
        rerender();
      });
      // شاشة القفل: «حساب جديد» لمحل جديد (بياخد شهر تجربة من السيرفر)
      if (opt.gate) { $('#cReset', el).remove(); $('#cUp', el).textContent = '🆕 محل جديد؟ أنشئ حساباً (تجربة مجانية لمدة شهر)'; }
      $('#cUp', el).onclick = e => run(e.target, async () => {
        const c = creds(); if (c.password.length < 6) throw new Error('كلمة السر قصيرة (6 أحرف على الأقل)');
        const j = await http('/auth/v1/signup', { method: 'POST', body: JSON.stringify(c) }, false);
        if (j && j.access_token) { setSession(j); toast('تم إنشاء الحساب'); rerender(); }
        else toast('تم إنشاء الحساب ✓ افتح بريدك واضغط رابط التأكيد، ثم اضغط «دخول»');
      });
      if (!opt.gate) $('#cReset', el).onclick = () => { st.url = ''; st.key = ''; saveSt(); rerender(); };
      return;
    }

    if (!st.company) {
      const gate = !!opt.gate;
      wrap(`<p>مسجّل باسم: <b>${esc(st.session.email || '')}</b></p><div id="cList" class="muted">جاري تحميل الشركات…</div>
        <div id="cNewBox"${gate ? ' hidden' : ''}><hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <p><b>${gate ? '🆕 محل جديد — جرّب البرنامج مجاناً لمدة شهر' : 'شركة جديدة على السحابة'}</b>${gate ? '' : ' — سيتم رفع بياناتك الموجودة على هذا الجهاز إليها.'}</p>
        ${fields([{ k: 'cname', l: gate ? 'اسم محلك' : 'اسم الشركة', full: 1 }], { cname: gate ? '' : db.settings.company })}
        <div class="form-actions"><button class="btn pri" id="cNew">${gate ? 'ابدأ التجربة' : 'إنشاء ورفع بياناتي'}</button></div></div>
        <div class="form-actions"><button class="btn" id="cMfa">🔐 تأكيد رمز الدخول</button><button class="btn" id="cOut">تسجيل الخروج</button></div>`);
      bindMfaButton(el,rerender);
      $('#cOut', el).onclick = async () => { if (await safeLogout()) { if (/^#\/(pos|sellersetup)/.test(location.hash)) route(); else rerender(); } };
      $('#cNew', el).onclick = async e => {
        const name = $('[name=cname]', el).value.trim() || (gate ? '' : 'شركتي');
        if (!name) return toast('اكتب اسم محلك', 1);
        e.target.disabled = true;
        try {
          const id = crypto.randomUUID();
          await http('/rest/v1/companies', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, name }) });
          // محل جديد بيبلّش فاضي: ولا شي من بيانات محل تاني كان على هالموبايل بيرتفع لعنده
          // (تسجيل الخروج ما بيمسح الموبايل) — وبنحفظ نسخة «قبل آخر رجوع» احتياط
          // بيانات شركة سابقة ما بترتفع لشركة جديدة
          if (gate || st.dataCompany) {
            if (typeof snapshotPre === 'function' && !(await snapshotPre())) throw new Error('تعذّر حفظ نسخة الإنقاذ — لم تُستبدل البيانات');
            db = seed(); db.settings.company = name;
            if (!(await save())) throw new Error('تعذّر حفظ الشركة على الجهاز');
          }
          Object.assign(st, { company: id, companyName: name, owner: true, lastPull: null, paidUntil: null }); markAllDirty();
          snap = recs(); await sync(true);
          if (gate) ownerHere(); else rerender();
        } catch (err) { toast(err.message, 1); e.target.disabled = false; }
      };
      http('/rest/v1/companies?select=id,name,owner&order=created_at').then(list => {
        const box = $('#cList', el); if (!box) return;
        box.innerHTML = list.length
          ? `<p><b>شركاتك على السحابة</b> — فتح شركة سيستبدل البيانات الموجودة على هذا الجهاز ببيانات السحابة.</p>` + list.map(c => `<div class="acts" style="margin-bottom:6px"><button class="btn" data-cid="${c.id}">📂 فتح: ${esc(c.name)}</button></div>`).join('')
          : (gate ? '' : 'لا توجد شركات على السحابة بعد.');
        if (!list.length) { const nb = $('#cNewBox', el); if (nb) nb.hidden = false; }
        $$('[data-cid]', box).forEach(b => (b.onclick = async () => {
          const c = list.find(x => x.id === b.dataset.cid);
          if ((db.invoices.length || db.items.length) && !confirm(`سيتم استبدال بيانات هذا الجهاز ببيانات "${c.name}" من السحابة. متابعة؟`)) return;
          b.disabled = true;
          try { await openCompany(c); rerender(); toast('تم فتح الشركة وتنزيل البيانات ✓'); }
          catch (err) { toast(err.message, 1); b.disabled = false; }
        }));
      }).catch(err => { const box = $('#cList', el); if (box) box.innerHTML = `<span class="bad">${esc(err.message)}</span>`; });
      return;
    }

    wrap(`<p>الشركة: <b>${esc(st.companyName || '')}</b><br>الحساب: ${esc(st.session.email || '')}<br>آخر مزامنة: ${ago(st.lastSync)}${pending() ? ` — <b>${pending()}</b> تغيير بانتظار الرفع` : ''}</p>
      ${lastErr && lastErr !== 'offline' ? `<p class="bad">${esc(lastErr)}</p>` : ''}
      <div class="acts"><button class="btn pri" id="cSync">🔄 مزامنة الآن</button><button class="btn" id="cMfa">🔐 ${st.owner?'حماية تسجيل الدخول':'تأكيد رمز الدخول'}</button>${st.owner ? '<button class="btn" id="cAdd">👤 إضافة مستخدم</button>' : ''}<button class="btn red" id="cOut">تسجيل الخروج</button><button class="btn red" id="cWipe">🚪 خروج وحذف البيانات من هذا الجهاز</button></div>
      <p class="muted" style="margin-top:10px">التطبيق يعمل بدون إنترنت، وتُرفع التغييرات تلقائياً عند عودة الاتصال.</p>`);
    bindMfaButton(el,rerender);
    $('#cSync', el).onclick = async () => { await sync(true); rerender(); };
    // خروج عادي: ما بيصير إلا بعد ما يرتفع كل شي (وإلا بتضيع التعديلات يلي ما ارتفعت)
    $('#cOut', el).onclick = async e => {
      const b = e.target; b.disabled = true;
      const ok = await safeLogout();
      if (ok) { if (/^#\/settings/.test(location.hash)) route(); if (/^#\/(pos|sellersetup)/.test(location.hash)) route(); else rerender(); }
      else { b.disabled = false; rerender(); }
    };
    // خروج ومسح: بس بعد ما يتأكد إنه كل شي ارتفع عالسحابة (ما بيضيع شي)
    $('#cWipe', el).onclick = async e => {
      const b = e.target; b.disabled = true;
      try {
        if (!navigator.onLine) throw new Error('يتطلب اتصالاً بالإنترنت — يجب التأكد من رفع كل البيانات إلى السحابة قبل الحذف');
        await sync(true);
        if (pending()) throw new Error(`يوجد ${pending()} تغيير لم يُرفع بعد — اضغط «🔄 مزامنة الآن» ثم أعد المحاولة`);
        if (!confirm('سيُغلق البرنامج على هذا الجهاز وتُحذف منه كل البيانات (الفواتير والزبائن والمواد والنسخ التلقائية).\n\nتبقى بياناتك محفوظة في السحابة، وتعود عند تسجيل الدخول من جديد.\n\nمتابعة؟')) { b.disabled = false; return; }
        if (!logout()) throw new Error(`يوجد ${pending()} تغيير لم يُرفع بعد — اضغط «🔄 مزامنة الآن» ثم أعد المحاولة`);
        if (typeof wipeLocalData === 'function') await wipeLocalData(false);
        try { localStorage.removeItem(SKEY); } catch (er) { /* */ }
        toast('✓ حُذفت البيانات من هذا الجهاز');
        setTimeout(() => { location.hash = '#/'; location.reload(); }, 600);
      } catch (err) { toast(err.message, 1); b.disabled = false; }
    };
    if (st.owner) $('#cAdd', el).onclick = () => modal('إضافة مستخدم للشركة',
      `<p class="muted">يجب أن يكون المستخدم قد أنشأ حساباً من التطبيق أولاً (من جهازه: الإعدادات ← إنشاء حساب جديد). بعد إضافته يسجّل الدخول ويختار الشركة.</p>` + fields([{ k: 'email', l: 'إيميل المستخدم', t: 'email', req: 1, full: 1 }]), {
        saveText: 'إضافة',
        onSave: d => {
          http('/rest/v1/rpc/add_member', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_email: d.email }) })
            .then(r => toast(r === 'ok' ? 'تمت إضافة المستخدم ✓' : 'لا يوجد حساب بهذا الإيميل — اطلب منه إنشاء حساب أولاً', r !== 'ok'))
            .catch(e => toast(e.message, 1));
        },
      });
  }
  // من شاشة نقطة البيع: المدير بيدخل بإيميله ← بيرجع الموبايل دفتر كامل (ما منلمس الجلسة إلا إذا الحساب صاحب شركة)
  async function ownerSwitch(email, password) {
    if (verifiedRequest()) throw new Error('أكمل طلب الاستعادة المعلق قبل تبديل الحساب');
    const j = await passwordLogin(email,password);
    const uid = j.user && j.user.id; if (!uid) throw new Error('تعذّر تسجيل الدخول');
    const { url, key } = cfg();
    const r = await fetch(url + '/rest/v1/companies?select=id,name,owner&owner=eq.' + uid + '&order=created_at', { headers: { apikey: key, Authorization: 'Bearer ' + j.access_token } });
    const list = r.ok ? await r.json() : [];
    if (!list.length) throw new Error('هذا الحساب ليس صاحب شركة — استخدم إيميل المدير الذي أنشأ الشركة');
    if (pending() && !list.some(c => c.id === st.company)) throw new Error('توجد عمليات لم تُرفع — لا يمكن تبديل الشركة قبل حفظها');
    if((st.privateSales||db.__salesProjection) && pending()) throw new Error('يجب رفع العمليات المعلّقة قبل تغيير الحساب');
    if(!setSession(j))throw Error('تعذّر حفظ جلسة الدخول'); st.posReq = null;
    const same = list.find(c => c.id === st.company);
    if(same && (st.privateSales||db.__salesProjection)) { if(pending()) throw new Error('يجب رفع العمليات المعلّقة قبل فتح دفتر المدير'); await openCompany(same); return; }
    if (same) { st.owner = true; if (st.coll) { st.coll = null; st.collSig = ''; st.lastPull = null; } saveSt(); ownerHere(); setTimeout(() => sync(), 300); return; }
    await openCompany(list[0]);
  }
  // موبايل المدير: بيرجع دفتر كامل (منشيل قفل نقطة البيع ووضع البيّاع عنه)
  function ownerHere() {
    try { localStorage.removeItem('daftar_seller'); localStorage.removeItem('daftar_pos_device'); localStorage.removeItem('daftar_rep_name'); } catch (e) { /* */ }
    st.posReq = null; saveSt();
    if (typeof applySellerUI === 'function') { applySellerUI(); location.hash = '#/'; route(); }
    toast('✓ أهلاً — هذا جهاز المدير، عاد البرنامج كاملاً');
  }
  async function openCompany(c) {
    if (pending() && st.company) throw new Error('توجد عمليات لم تُرفع — لا يمكن إعادة فتح الشركة أو تبديلها قبل حفظها');
    const backup = db;
    Object.assign(st, { company: c.id, companyName: c.name, owner: c.owner === st.session.uid, lastPull: null, dirty: {}, coll: null, collSig: '', paidUntil: null, admin: false });
    db = { ...seed(), accounts: [], items: [], groups: [], invoices: [], vouchers: [], entries: [], seq: {} };
    try {
      const gen = await genFetch(c.id);
      if (gen !== null) { st.gen = gen; st.genCompany = c.id; }
      if (!st.owner) { await collCheck(); await syncRepIdentity(); } // canonical identity before first pull
      await pull();
      if (!db.accounts.length && st.owner) {
        // An incomplete chart of accounts must not erase already downloaded documents.
        db.accounts = seed().accounts;
        db.settings = { ...seed().settings, ...db.settings };
        markAllDirty();
      }
      { const j = JSON.stringify(db); if (window.Store) { if (!(await Store.write(j))) throw new Error('تعذّر حفظ بيانات الشركة'); } else localStorage.setItem(DBKEY, j); } _eng = null; _acc = null; snap = recs();
      $('#coName').textContent = db.settings.company;
      // مبيعات كانت محفوظة من قبل ما ينوقف هالموبايل: بترجع وبترتفع هلق
      const sx = readStash();
      if (sx && sx.company === c.id && gen !== null && (sx.gen || 0) !== gen) {
        const all = readQuarantine();
        all.push({ company: c.id, user: st.session.uid, at: Date.now(), from: sx.gen || 0, to: gen, docs: sx.docs.map(({ kind, ...d }) => ({ key: kind + '/' + d.id, data: d })), rejected: [] });
        localStorage.setItem(QUAR, JSON.stringify(all)); localStorage.removeItem(STASH);
      } else if (sx && sx.company === c.id) {
        let n = 0;
        for (const { kind, ...d } of sx.docs) if (KINDS.includes(kind) && !db[kind].some(x => x.id === d.id)) { db[kind].push(d); n++; }
        if (n) { if (!(await save())) throw new Error('لم يكتمل استرجاع العمليات المحفوظة'); toast(`✓ ${n} فاتورة/سند كانت محفوظة — جارٍ رفعها إلى المدير`); }
        localStorage.removeItem(STASH);
      }
      await sync();
      if (st.owner) ownerHere();
      else if (typeof applySellerUI === 'function') { applySellerUI(); setTimeout(() => { location.hash = '#/'; route(); }, 50); }
    } catch (e) {
      db = backup; Object.assign(st, { company: null, companyName: null, paidUntil: null, admin: false, lastPull: null, dirty: {}, coll: null, collSig: '' }); saveSt(); snap = recs();
      throw e;
    }
  }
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

  /* ---------- الترقيم: كل جهاز بيحجز الرقم الجاي من السيرفر سلفاً — ما بيتكرر رقم بين جهازين ---------- */
  st.res = st.res || {};
  // Reservations belong to a company, not just a document type.
  if (st.resCompany !== st.company) { st.res = {}; st.resCompany = st.company; saveSt(); }
  const resBusy = {};
  function reservationScope() {
    if (st.resCompany === st.company) return;
    st.res = {}; st.resCompany = st.company; saveSt();
  }
  async function reserve(key) {
    reservationScope();
    const company = st.company, token = company + '/' + key;
    if (!key || !linked() || st.res[key] || resBusy[token] || !navigator.onLine) return;
    resBusy[token] = 1;
    try {
      const n = await http('/rest/v1/rpc/take_no', { method: 'POST', body: JSON.stringify({ p_company: company, p_key: key, p_min: num(db.seq[key]) }) });
      if (st.company === company && st.resCompany === company && Number.isSafeInteger(num(n)) && num(n) > 0) { st.res[key] = num(n); if (!saveSt()) delete st.res[key]; }
    } catch (e) { /* الدالة لسا ما انعملت بالسيرفر، أو ما في نت — منرجع للترقيم المحلي */ }
    finally { delete resBusy[token]; }
  }
  // الرقم المحجوز (إذا في) — وبعدها منحجز يلي بعده بالخلفية
  function take(key) {
    reservationScope();
    const n = st.res[key]; if (!n) return 0;
    delete st.res[key];
    // Do not consume a reservation which could reappear on restart after a failed storage write.
    if (!saveSt()) return 0;
    setTimeout(() => reserve(key), 300);
    return n;
  }
  const seqKey = (d, kind) => (kind === 'entries' ? 'entry' : d.type + (d.rep ? '@' + d.rep : ''));
  // رقم انعمل بلا نت (محلي) وطلع مكرر مع جهاز تاني: منعطيه رقم جديد من السيرفر
  async function fixDupNumbers() {
    if (!linked()) return;
    const fixed = [];
    for (const kind of ['invoices', 'vouchers', 'entries']) {
      const groups = {};
      for (const d of db[kind]) { const k = seqKey(d, kind) + '#' + d.no; (groups[k] = groups[k] || []).push(d); }
      for (const k in groups) {
        const g = groups[k]; if (g.length < 2) continue;
        const local = g.filter(d => d.nl).sort((a, b) => num(b.created) - num(a.created));
        // منخلّي واحد (يلي رقمه من السيرفر، أو الأقدم) ومنغيّر رقم الباقي المحليين
        const keep = g.find(d => !d.nl) || local[local.length - 1];
        for (const d of local) {
          if (d === keep) continue;
          let n = 0;
          const sk = seqKey(d, kind);
          try { n = num(await http('/rest/v1/rpc/take_no', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_key: sk, p_min: num(db.seq[sk]) }) })); } catch (e) { /* */ }
          if (!n) continue;
          // Keep the printed number as a searchable historical alias, without touching amounts.
          if (!Number.isSafeInteger(n) || n <= 0 || db[kind].some(x => seqKey(x,kind) === sk && x.no === n)) continue;
          const old = d.no;
          d.previousNos = [...new Set([...documentNumberHistory(d), old].filter(x => Number.isSafeInteger(x) && x > 0))];
          d.no = n; delete d.nl; db.seq[sk] = Math.max(num(db.seq[sk]), n);
          fixed.push(`${kind === 'invoices' ? 'فاتورة' : kind === 'vouchers' ? 'سند' : 'قيد'} ${old} ← ${n}`);
        }
      }
    }
    if (fixed.length) { save(); toast('🔢 تم تغيير رقم مكرر (أُنشئ دون إنترنت): ' + fixed.join('، '), 1); }
  }

  /* ---------- نسخة احتياطية يومية على السحابة (لصاحب الشركة) ----------
     النسخ يلي على الموبايل بتروح إذا ضاع الموبايل أو انمسح المتصفح — هي بتضل بالسحابة وبترجعلها من أي جهاز.
     نسخة وحدة باليوم (أول مزامنة ناجحة)، مضغوطة، آخر BAK_DAYS يوم. ما منكتب فوق نسخة اليوم إذا انعملت. */
  const BAK_DAYS = 30;
  const dayStr = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  async function pack(str) {
    if (!window.CompressionStream) return 'js:' + str;
    const blob = await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const url = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
    return 'gz:' + String(url).slice(String(url).indexOf(',') + 1);
  }
  async function unpack(t) {
    t = String(t || '');
    if (t.startsWith('js:')) return t.slice(3);
    if (!t.startsWith('gz:')) throw new Error('نسخة غير معروفة');
    if (!window.DecompressionStream) throw new Error('هذا المتصفح قديم ولا يستطيع فتح النسخة — حدّثه');
    const bin = atob(t.slice(3)), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  let bakBusy = false;
  async function cloudBackup(force) {
    if (bakBusy || !linked() || !st.owner) return;
    if (!navigator.onLine) { if (force) throw new Error('لا يوجد اتصال بالإنترنت'); return; }
    const day = dayStr(new Date());
    if (!force && st.bakDay === day) return;
    // إذا الجدول ناقص أو صار خطأ: منرجع نجرّب بعد ساعة (مش مع كل مزامنة)
    if (!force && st.bakFail && Date.now() - st.bakFail < 36e5) return;
    // ما منحفظ نسخة فاضية (موبايل لسا ما نزلت عليه البيانات)
    if (!db.invoices.length && !db.items.length && !db.vouchers.length) return;
    bakBusy = true;
    try {
      const raw = JSON.stringify(db), data = await pack(raw);
      const info = { inv: db.invoices.length, vch: db.vouchers.length, items: db.items.length, raw: raw.length, ver: typeof APP_VERSION === 'string' ? APP_VERSION : '' };
      // «نسخة هلق» بتكتب فوق نسخة اليوم، الأوتوماتيكية لا
      await http('/rest/v1/backups', { method: 'POST', headers: { Prefer: `resolution=${force ? 'merge' : 'ignore'}-duplicates,return=minimal` }, body: JSON.stringify({ company_id: st.company, day, data, size: data.length, info }) });
      const old = dayStr(new Date(Date.now() - BAK_DAYS * 864e5));
      await http('/rest/v1/backups?company_id=eq.' + encodeURIComponent(st.company) + '&day=lt.' + old, { method: 'DELETE' }).catch(() => {});
      st.bakDay = day; st.bakAt = Date.now(); st.bakFail = 0; st.bakErr = ''; saveSt();
    } catch (e) {
      st.bakFail = Date.now(); st.bakErr = String(e && e.message || e); saveSt();
      if (force) { bakBusy = false; throw e; }
    }
    bakBusy = false;
  }
  async function backupList() {
    if (!linked() || !st.owner) return [];
    const l = await http('/rest/v1/backups?select=day,size,info,created_at&company_id=eq.' + encodeURIComponent(st.company) + '&order=day.desc');
    return Array.isArray(l) ? l : [];
  }
  async function backupGet(day) {
    const l = await http('/rest/v1/backups?select=data&company_id=eq.' + encodeURIComponent(st.company) + '&day=eq.' + encodeURIComponent(day));
    if (!Array.isArray(l) || !l.length) throw new Error('النسخة غير موجودة');
    return JSON.parse(await unpack(l[0].data));
  }

  // تسجيل الخروج بيمسح قائمة التعديلات يلي لسا ما ارتفعت: فما منسمح فيه إلا وهي فاضية
  function logout() {
    if (mfaBusy) { toast('أكمل التحقق قبل تسجيل الخروج',1); return false; }
    if (verifiedRequest()) { toast('أكمل طلب الاستعادة المعلق قبل تسجيل الخروج',1); return false; }
    if (pending()) return false;
    const { url, key } = cfg();
    if (st.session) fetch(url + '/auth/v1/logout', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + st.session.access_token } }).catch(() => {});
    if (st.company) st.dataCompany = st.company;
    Object.assign(st, { session: null, company: null, companyName: null, paidUntil: null, admin: false, owner: false, lastPull: null, lastSync: null, dirty: {}, posReq: null, coll: null, collSig: '' });
    saveSt(); pill();
    return true;
  }
  // خروج آمن: إذا في تعديلات ما ارتفعت منجرّب نرفعها؛ إذا ما ارتفعت ما منطلع (وما منمسح شي)
  async function safeLogout() {
    if (pending()) {
      if (navigator.onLine) await sync(true);
      if (pending()) {
        const head = `⚠️ لم يتم تسجيل الخروج: يوجد ${pending()} تغيير لم يُرفع إلى السحابة بعد، وهو محفوظ على هذا الجهاز.\n`;
        const what = expired()
          ? `السبب: انتهى الاشتراك، والسحابة لا تقبل الرفع. ${SUB_CONTACT}؛ بعد التجديد اضغط «🔄 مزامنة الآن» ثم سجّل الخروج. لا تحذف البرنامج أو بيانات المتصفح قبل ذلك.`
          : !navigator.onLine || lastErr === 'offline'
            ? 'السبب: لا يوجد اتصال بالإنترنت. شغّل الإنترنت، اضغط «🔄 مزامنة الآن»، وبعد نجاحها أعد تسجيل الخروج.'
            : 'اضغط «🔄 مزامنة الآن»، وبعد نجاحها أعد تسجيل الخروج.';
        toast(head + what, 1);
        if (expired()) alert(head + what); // رسالة طويلة ومهمة: ما منخليها تختفي بعد ثواني
        return false;
      }
    }
    return logout();
  }

  /* ---------- الإقلاع ---------- */
  versionScope();
  snap = recs();
  window.addEventListener('online', () => { lastErr = ''; sync(); });
  window.addEventListener('offline', pill);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  // أول ما تطلع من الفاتورة/القيد: منزّل يلي فاتك
  window.addEventListener('hashchange', () => { if (!editingNow() && (pullLater || pending())) schedule(400); });
  setInterval(() => sync(), 30000);
  $('#syncPill').onclick = () => { if (!st.owner && linked()) sync(true); else go('#/settings'); };
  pill();
  setTimeout(() => sync(), 800);

  // عضو بشركة مش صاحبها (متل المندوب) = وضع البيّاع تلقائياً على موبايله
  if (typeof applySellerUI === 'function') setTimeout(() => { applySellerUI(); route(); }, 0); // كمان شاشة القفل بتحتاج Cloud جاهز
  return { track, card, sync, pill, exportPending, reserve, take, posJoin, posCheck, ownerSwitch, posList, posApprove, posRevoke, posNotify, collApprove, collList, collSet, collUnset, cloudBackup, rejFetch, rejDone, rejects: () => rejects, adminList, adminSet, subCheck, repSeen: () => repSeen, stale: () => stale(), backupList, backupGet, verifiedSnapshotList, captureVerifiedSnapshot, restoreVerifiedSnapshot, info: () => ({ verifiedRestorePending: !!verifiedRequest(), dataCompany: st.dataCompany || null, restoreFence: !!(st.company && st.genCompany === st.company), bakAt: st.bakAt || 0, bakDay: st.bakDay || '', bakErr: st.bakErr || '',  linked: linked(), pending: pending(), reviewPending: !!(st.docConflict&&st.docConflict.company===st.company), recoveryPending: !!st.cloudAcceptance, busy, lastSync: st.lastSync, configured: configured(), owner: !!(linked() && st.owner), member: !!(configured() && st.company && !st.owner), collector: !!(configured() && st.company && !st.owner && st.coll), coll: st.coll || null, company: st.company || '', posReq: st.posReq || null, signedIn: !!st.session, relink: !!st.relink, stash: readStash(), email: st.session?.email || '', userId: st.session?.uid || '', paidUntil: (configured() && st.company && st.paidUntil) || null, expired: expired(), admin: !!(linked() && st.owner && st.admin) }) };
})();
window.Cloud = Cloud;
if (/^#\/settings/.test(location.hash)) route();
