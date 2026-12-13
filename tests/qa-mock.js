'use strict';
// Test-server transformation only. NEVER copied to dist-qa or deployed.
const MOCK_ORIGINS = Object.freeze(['https://aln021-ci.supabase.co','https://aln003-qa.supabase.co','https://aln004-qa.supabase.co','https://aln004-security.supabase.co']);
const MOCK_URL = MOCK_ORIGINS[0];
function testConfigSource() {
  return 'window.DAFTAR_CLOUD = Object.freeze('+JSON.stringify({url:MOCK_URL,key:'synthetic-ci-key'})+');';
}
function testCloudSource(source) {
  const start='  const cfg = () => {', end='  const configured = () =>';
  const i=source.indexOf(start), j=source.indexOf(end,i);
  if(i<0||j<0||source.indexOf(start,i+1)>=0) throw new Error('Unrecognized cloud configuration');
  const replacement=`  const cfg = () => {
    const c=window.DAFTAR_CLOUD||{}, allowed=${JSON.stringify(MOCK_ORIGINS)};
    const url=String(st.url||c.url||'').replace(/\\/+$/,'');
    if(location.hostname!=='127.0.0.1'||location.protocol!=='http:'||!allowed.includes(url))
      return {url:'',key:''};
    return {url,key:'synthetic-ci-key'};
  };
`;
  return source.slice(0,i)+replacement+source.slice(j);
}
function canonical(x) {
  return Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const recordKey=r=>r.company_id+'/'+r.kind+'/'+r.id;
// A deterministic in-memory approximation. RLS and real transaction semantics
// remain the responsibility of the actual PostgreSQL regression suite.
function versionedMock(initial=[]) {
  const rows=new Map();let clock=Date.now();
  const stamp=()=>new Date(++clock).toISOString();
  const copy=x=>JSON.parse(JSON.stringify(x));
  function put(r) {
    if(r.updated_at && Number.isFinite(Date.parse(r.updated_at))) clock=Math.max(clock,Date.parse(r.updated_at));
    const s={...copy(r),updated_at:r.updated_at||stamp()};
    rows.set(recordKey(s),s);return s;
  }
  initial.forEach(r=>put({company_id:'c1',deleted:false,...r}));
  function save(company,records,denyIds=[]) {
    if(company!=='c1'||!Array.isArray(records)||records.length>10000) return {statusCode:400,body:{message:'invalid mock request'}};
    if(records.some(r=>denyIds.includes(r.id)))return {statusCode:403,body:{message:'new row violates row-level security policy'}};
    const keys=new Set(), staged=new Map(rows), documents=[];
    for(const r of records) {
      const row={company_id:company,kind:r.kind,id:r.id,data:r.data,deleted:r.deleted};
      const k=recordKey(row), prev=staged.get(k), financial=['invoices','vouchers'].includes(r.kind);
      if(keys.has(k))return {statusCode:400,body:{message:'duplicate document in batch'}};
      keys.add(k);
      if(financial) {
        if(prev&&equal(prev.data,row.data)&&prev.deleted===row.deleted) {
          documents.push({kind:r.kind,id:r.id,status:'unchanged',updated_at:prev.updated_at});continue;
        }
        if(prev?(!r.expected_updated_at||prev.updated_at!==r.expected_updated_at):(!!r.expected_updated_at||r.deleted))
          return {statusCode:200,body:{status:'conflict',document:{kind:r.kind,id:r.id}}};
      }
      const updated_at=stamp();staged.set(k,{...copy(row),updated_at});
      if(financial)documents.push({kind:r.kind,id:r.id,status:'saved',updated_at});
    }
    rows.clear();for(const [k,v] of staged)rows.set(k,v);
    return {statusCode:200,body:{status:'saved',documents}};
  }
  return {rows,put,save};
}
module.exports={MOCK_ORIGINS,MOCK_URL,testCloudSource,testConfigSource,versionedMock};
