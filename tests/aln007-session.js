'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
async function verify(source, assert, log) {
  const part=source.slice(source.indexOf('  function setSession(j)'),source.indexOf('  /* ---------- رفع وتنزيل'));
  const logout=source.slice(source.indexOf('  function logout()'),source.indexOf('  // خروج آمن:'));
  const verified=source.slice(source.indexOf('  const verifiedScope ='),source.indexOf('  function requireVerifiedOwner()'));
  assert.ok(verified.includes('const verifiedRequest ='));
  assert.ok(part.includes('async function ensureToken') && logout.includes('function logout'));
  const make=new Function(part+logout+verified+`
    let st={session:{access_token:'old',refresh_token:'refresh-old',expires_at:0,uid:'user-A'},company:'company-A',owner:true,dirty:{}};
    let requests=[],writes=0,waiting=0;
    const cfg=()=>({url:'https://synthetic.invalid',key:'fake-key'}),saveSt=()=>{writes++;return true},pending=()=>waiting,pill=()=>{},linked=()=>!!st.session&&!!st.company,toast=()=>{};
    const fetch=url=>url.includes('/logout')?Promise.resolve({ok:true}):new Promise((resolve,reject)=>requests.push({resolve,reject}));
    return {ensureToken,logout,setSession,requests,state:()=>st,writes:()=>writes,setPending:n=>{waiting=n}};
  `);
  const success=(uid='user-A')=>({ok:true,json:async()=>({access_token:'new-'+uid,refresh_token:'next-'+uid,expires_in:3600,user:{id:uid}})});
  const denied=()=>({ok:false,status:401,json:async()=>({})});
  {
    const h=make(),p=h.ensureToken(),q=h.ensureToken();assert.equal(h.requests.length,1);
    h.requests[0].resolve(success());const results=await Promise.all([p,q]);
    assert.equal(results[0],results[1]);assert.equal(h.state().session.access_token,'new-user-A');assert.equal(h.writes(),1);
    log('PASS ALN-007 concurrent callers share a single refresh');
  }
  {
    const h=make(),p=h.ensureToken(),result=Promise.allSettled([p]);assert.equal(h.logout(),true);
    h.requests[0].resolve(success());assert.equal((await result)[0].status,'rejected');assert.equal(h.state().session,null);assert.equal(h.state().company,null);
    log('PASS ALN-007 delayed successful refresh cannot restore a logged-out session');
  }
  for(const reply of [success(),denied()]) {
    const h=make(),p=h.ensureToken(),result=Promise.allSettled([p]);h.setSession({access_token:'B',refresh_token:'B-refresh',expires_in:3600,user:{id:'user-B'}});
    h.requests[0].resolve(reply);assert.equal((await result)[0].status,'rejected');assert.equal(h.state().session.uid,'user-B');assert.equal(h.state().session.access_token,'B');
  }
  log('PASS ALN-007 old successful or failed refresh cannot overwrite or clear a new account');
  {
    const h=make(); h.state().verifiedRestoreRequests={'company-A/user-A':{p_request_id:'qa'}};
    assert.equal(h.logout(),false);assert.equal(h.state().session.uid,'user-A');
    log('PASS R8.4 unresolved verified restore prevents logout');
  }
  {
    const h=make(),p=h.ensureToken(),result=Promise.allSettled([p]);h.requests[0].reject(new Error('offline'));assert.equal((await result)[0].status,'rejected');assert.equal(h.state().session.access_token,'old');
    const q=h.ensureToken();assert.equal(h.requests.length,2);h.requests[1].resolve(success());await q;assert.equal(h.state().session.access_token,'new-user-A');
    log('PASS ALN-007 transient network failure keeps session and permits retry');
  }
  {
    const h=make(),p=h.ensureToken(),q=h.ensureToken(),result=Promise.allSettled([p,q]);h.requests[0].resolve(denied());assert.ok((await result).every(r=>r.status==='rejected'));assert.equal(h.state().session,null);assert.equal(h.writes(),1);
    log('PASS ALN-007 genuine current-session rejection clears session once');
  }
  {
    const h=make(),p=h.ensureToken(),result=Promise.allSettled([p]);h.requests[0].resolve(success('wrong-user'));assert.equal((await result)[0].status,'rejected');assert.equal(h.state().session.uid,'user-A');
    h.setPending(1);assert.equal(h.logout(),false);assert.equal(h.state().company,'company-A');assert.equal(h.state().session.uid,'user-A');
    log('PASS ALN-007 wrong-account response rejected and pending-data logout guard retained');
  }
}
verify(fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8'),assert,console.log).catch(e=>{console.error(e);process.exitCode=1;});
