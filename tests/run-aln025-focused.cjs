'use strict';
const assert=require('node:assert/strict');
const {serve,close}=require('./helpers');
const specs=[["./hardening.test.js","more than fifty rejected edits"],["./rejects.test.js","التعديل المرفوض يُرسل للمدير"],["./rejects.test.js","إذا جدول المدير لسا ما انعمل"],["./whatsapp.test.js","PNG عالية الجودة (عرض 1152)"]];
(async()=>{
 const {srv,url}=await serve();let passed=0,failed=0;
 try{
  for(const [file,fragment] of specs){
   const selected=require(file).filter(t=>t.name.includes(fragment));
   assert.equal(selected.length,1,'Expected exactly one test: '+fragment);
   const t=selected[0];let timer;
   try{await Promise.race([t.fn(url),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout 60s')),60000);})]);passed++;console.log('PASS '+t.name);}
   catch(e){failed++;console.error('FAIL '+t.name+'\n'+e.stack);}
   finally{clearTimeout(timer);}
  }
 }finally{await close();srv.close();}
 console.log('ALN-025 targeted browser: '+passed+' passed, '+failed+' failed');
 process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
