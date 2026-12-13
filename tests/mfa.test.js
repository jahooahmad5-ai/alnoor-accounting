'use strict';
// Mocked Auth contract tests; never contacts Supabase.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','cloud.js'),'utf8');
const start=source.indexOf('function createMfaClient('),end=source.indexOf('  let mfaBusy=false;',start);
const create=vm.runInNewContext('('+source.slice(start,end).trim()+')');
const factorId='11111111-1111-4111-8111-111111111111',challengeId='22222222-2222-4222-8222-222222222222';
const factor={id:factorId,status:'verified',factor_type:'totp'};
const session={access_token:'one',refresh_token:'r',user:{id:'qa',factors:[factor]}};
const upgraded={access_token:'two',refresh_token:'r2',user:{id:'qa'}};
function setup(options={}){
 let calls=[],active=true;
 const client=create({alive:()=>active,claims:t=>t==='two'?{aal:'aal2',sub:'qa'}:{aal:'aal1',sub:'qa'},
 ask:async()=>options.cancel?null:{factorId,code:options.code||'123456'},
 call:async(s,path,method,body)=>{calls.push({path,body,token:s.access_token});if(options.scopeChange)active=false;
 if(path==='/user')return {id:'qa',factors:[]};
 if(path==='/factors')return {id:factorId,totp:{secret:'ABCDEFGHIJKLMNOP'}};
 if(path.endsWith('/challenge'))return {id:challengeId};
 if(path.endsWith('/verify')){if(options.wrongCode)throw Error('wrong OTP');return options.response||upgraded;}
 throw Error('unexpected path');}});
 return {client,calls};
}
module.exports=[
{name:'MFA: manager login exchanges challenge for an AAL2 session',fn:async()=>{const {client,calls}=setup();assert.equal((await client.stepUp(session)).access_token,'two');assert.equal(calls.length,2);assert.equal(calls[1].body.challenge_id,challengeId);}},
{name:'MFA: ordinary login and representative do not require a second factor',fn:async()=>{const {client,calls}=setup();const s={...session,user:{id:'rep',factors:[]}};assert.equal(await client.stepUp(s),s);assert.equal(calls.length,0);}},
{name:'MFA: cancellation never verifies or replaces the session',fn:async()=>{const {client,calls}=setup({cancel:true});await assert.rejects(client.stepUp(session));assert.equal(calls.length,0);}},
{name:'MFA: reject invalid or incorrect OTP',fn:async()=>{const a=setup({code:'abc'});await assert.rejects(a.client.stepUp(session));assert.equal(a.calls.length,0);const b=setup({wrongCode:true});await assert.rejects(b.client.stepUp(session));assert.equal(b.calls.length,2);}},
{name:'MFA: reject different user, invalid AAL, stale session',fn:async()=>{await assert.rejects(setup({response:{...upgraded,user:{id:'other'}}}).client.stepUp(session));await assert.rejects(setup({response:{...upgraded,access_token:'one'}}).client.stepUp(session));const a=setup({scopeChange:true});await assert.rejects(a.client.stepUp(session));assert.equal(a.calls.length,1);}},
{name:'MFA: opt-in enrollment requires verification before returning a new session',fn:async()=>{const {client,calls}=setup();const r=await client.enroll({...session,user:{id:'qa',factors:[]}});assert.equal(r.access_token,'two');assert.equal(calls.map(x=>x.path).join(','),'/user,/factors,/factors/'+factorId+'/challenge,/factors/'+factorId+'/verify');}},
];
