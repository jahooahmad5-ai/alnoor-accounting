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
 let calls=[],active=true,attempt=0;
 const client=create({newFactorName:()=> 'Alnoor-test-'+(++attempt),alive:()=>active,claims:t=>t==='two'?{aal:'aal2',sub:'qa'}:{aal:'aal1',sub:'qa'},
 ask:async()=>options.cancel?null:{factorId,code:options.code||'123456'},
 call:async(s,path,method,body)=>{calls.push({path,body,token:s.access_token});if(options.scopeChange)active=false;
 if(path==='/user'){if(options.userError)throw Error('network unavailable');return options.user||{id:'qa',factors:[factor]};}
 if(path==='/factors'){
 if(options.usedNames){if(options.usedNames.includes(body.friendly_name))throw Error('duplicate factor friendly name');options.usedNames.push(body.friendly_name);}
 return {id:factorId,totp:{secret:'ABCDEFGHIJKLMNOP'}};}
 if(path.endsWith('/challenge'))return {id:challengeId};
 if(path.endsWith('/verify')){if(options.wrongCode)throw Error('wrong OTP');return options.response||upgraded;}
 throw Error('unexpected path');}});
 return {client,calls};
}
module.exports=[
{name:'MFA: manager login exchanges challenge for an AAL2 session',fn:async()=>{const {client,calls}=setup();assert.equal((await client.stepUp(session)).access_token,'two');assert.equal(calls.length,3);assert.equal(calls[0].path,'/user');assert.equal(calls[0].token,'one');assert.equal(calls[2].body.challenge_id,challengeId);}},
{name:'MFA: ordinary login and representative do not require a second factor',fn:async()=>{const {client,calls}=setup({user:{id:'rep',factors:[]}});const s={...session,user:{id:'rep',factors:[]}};assert.equal((await client.stepUp(s)).access_token,'one');assert.equal(calls.length,1);}},
{name:'MFA: cancellation never verifies or replaces the session',fn:async()=>{const {client,calls}=setup({cancel:true});await assert.rejects(client.stepUp(session));assert.equal(calls.length,1);}},
{name:'MFA: reject invalid or incorrect OTP',fn:async()=>{const a=setup({code:'abc'});await assert.rejects(a.client.stepUp(session));assert.equal(a.calls.length,1);const b=setup({wrongCode:true});await assert.rejects(b.client.stepUp(session));assert.equal(b.calls.length,3);}},
{name:'MFA: reject different user, invalid AAL, stale session',fn:async()=>{await assert.rejects(setup({response:{...upgraded,user:{id:'other'}}}).client.stepUp(session));await assert.rejects(setup({response:{...upgraded,access_token:'one'}}).client.stepUp(session));const a=setup({scopeChange:true});await assert.rejects(a.client.stepUp(session));assert.equal(a.calls.length,1);}},
{name:'MFA: opt-in enrollment requires verification before returning a new session',fn:async()=>{const {client,calls}=setup({user:{id:'qa',factors:[]}});const r=await client.enroll({...session,user:{id:'qa',factors:[]}});assert.equal(r.access_token,'two');assert.equal(calls.map(x=>x.path).join(','),'/user,/factors,/factors/'+factorId+'/challenge,/factors/'+factorId+'/verify');}},
{name:'MFA regression: omitted token factors still require OTP from authoritative user',fn:async()=>{const {client,calls}=setup();assert.equal((await client.stepUp({...session,user:{id:'qa'}})).access_token,'two');assert.equal(calls.length,3);}},
{name:'MFA regression: stale empty token factors still require OTP',fn:async()=>{const {client,calls}=setup();assert.equal((await client.stepUp({...session,user:{id:'qa',factors:[]}})).access_token,'two');assert.equal(calls.length,3);}},
{name:'MFA: authoritative user without factors is legal (GoTrue omitempty)',fn:async()=>{const {client,calls}=setup({user:{id:'qa'}});assert.equal((await client.stepUp({...session,user:{id:'qa'}})).access_token,'one');assert.equal(calls.length,1);}},
{name:'MFA: fail closed if authoritative user request fails',fn:async()=>{const {client,calls}=setup({userError:true});await assert.rejects(client.stepUp({...session,user:{id:'qa'}}));assert.equal(calls.length,1);}},
{name:'MFA: fail closed if authoritative account differs',fn:async()=>{const {client,calls}=setup({user:{id:'other',factors:[]}});await assert.rejects(client.stepUp({...session,user:{id:'qa'}}));assert.equal(calls.length,1);}},
{name:'MFA: fail closed on malformed authoritative factors',fn:async()=>{for(const factors of [null,{},[null],[{...factor,status:'unknown'}],[{...factor,id:'invalid'}]]){const {client,calls}=setup({user:{id:'qa',factors}});await assert.rejects(client.stepUp({...session,user:{id:'qa'}}));assert.equal(calls.length,1);}}},
{name:'MFA: contradictory token and authoritative factors require fresh login',fn:async()=>{const {client,calls}=setup({user:{id:'qa'}});await assert.rejects(client.stepUp(session));assert.equal(calls.length,1);}},
{name:'MFA: unverified factor does not require OTP',fn:async()=>{const {client,calls}=setup({user:{id:'qa',factors:[{...factor,status:'unverified'}]}});assert.equal((await client.stepUp({...session,user:{id:'qa'}})).access_token,'one');assert.equal(calls.length,1);}},
{name:'MFA: unsupported verified factor fails closed',fn:async()=>{const {client,calls}=setup({user:{id:'qa',factors:[{...factor,factor_type:'phone'}]}});await assert.rejects(client.stepUp({...session,user:{id:'qa'}}));assert.equal(calls.length,1);}},
{name:'MFA retry: abandoned unnamed enrollment does not collide',fn:async()=>{const usedNames=[''];const {client,calls}=setup({user:{id:'qa',factors:[{...factor,status:'unverified'}]},usedNames});const s={...session,user:{id:'qa'}};assert.equal((await client.enroll(s)).access_token,'two');assert.equal(calls[1].body.friendly_name,'Alnoor-test-1');assert.equal(usedNames.length,2);}},
{name:'MFA retry: cancelled enrollment can restart without removing factors',fn:async()=>{const usedNames=[''];const {client,calls}=setup({user:{id:'qa',factors:[{...factor,status:'unverified'}]},cancel:true,usedNames});const s={...session,user:{id:'qa'}};await assert.rejects(client.enroll(s));await assert.rejects(client.enroll(s));assert.equal(usedNames.join(','),',Alnoor-test-1,Alnoor-test-2');assert.equal(calls.map(x=>x.path).join(','),'/user,/factors,/user,/factors');}},
{name:'MFA retry: verified factor is challenged instead of replaced',fn:async()=>{const {client,calls}=setup();assert.equal((await client.enroll(session)).access_token,'two');assert.equal(calls.some(x=>x.path==='/factors'),false);}},
];
