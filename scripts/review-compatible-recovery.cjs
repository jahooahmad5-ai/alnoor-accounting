'use strict';
// Freeze a recoverable, protocol-compatible reference package. Never deploy.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const pinned='b5b5109eae3bee96d98a514a33bb56db2309990e';
const expected='edf4d231475bd9ab5a766c966d5f61983d35a55c8cdf1667aeaa0628072697b1';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'alnoor-recovery-reference-'));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const git=(args,cwd=root)=>execFileSync('git',args,{cwd,stdio:'pipe',encoding:'utf8'}).trim();
function inventory(dir){
 const result={};
 function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const p=path.join(d,e.name);
  if(e.isDirectory())walk(p);else{assert.ok(e.isFile());result[path.relative(dir,p).split(path.sep).join('/')]=sha(fs.readFileSync(p));}
 }}walk(dir);return result;
}
try{
 const work=path.join(tmp,'reference');
 git(['worktree','add','--detach',work,pinned]);
 execFileSync(process.execPath,['scripts/review-production-package.cjs'],{cwd:work,env:{...process.env,ALNOOR_RETAIN_REVIEW:'1'},stdio:'inherit'});
 const a=path.join(work,'commercial-reviewed-assets');
 const evidence=JSON.parse(fs.readFileSync(path.join(work,'commercial-review-evidence.json')));
 assert.equal(evidence.commit,pinned);assert.equal(evidence.releaseId,expected);
 assert.equal(evidence.origin,'https://alnoor-accounting.com');
 const inv=inventory(a);
 const dest=path.join(root,'commercial-recovery-reference');
 assert.ok(!fs.existsSync(dest));
 fs.cpSync(a,dest,{recursive:true,errorOnExist:true,force:false});
 assert.deepEqual(inventory(dest),inv);
 const current=JSON.parse(fs.readFileSync(path.join(root,'commercial-review-evidence.json')));
 if(current.releaseId===expected)assert.deepEqual(inventory(path.join(root,'commercial-reviewed-assets')),inv);
 fs.writeFileSync(path.join(root,'commercial-recovery-evidence.json'),JSON.stringify({
  ...evidence,authorization:'REVIEW ONLY; NO DEPLOYMENT',fileSHA256:inv,
  scope:'Pinned sealed 7.71 known tested runtime for returning from later compatible update; not a fix for a defect in 7.71 itself, not database rollback or legacy 7.62.'
 },null,2));
 console.log('PASS pinned compatible recovery reference: '+Object.keys(inv).length+' files, exact SHA256 inventory, release '+expected);
}finally{
 try{git(['worktree','remove','--force',path.join(tmp,'reference')]);}catch(e){}
 fs.rmSync(tmp,{recursive:true,force:true});
}
