-- READ ONLY. Catalog metadata only; compare results to documented baseline.
with n as (select oid,nspname from pg_namespace where nspname in ('public','alnoor_internal')),
t as (select c.*,n.nspname from pg_class c join n on n.oid=c.relnamespace where c.relkind in ('r','p')),
objects as (
 select 'table' as kind,t.nspname||'.'||t.relname as name,md5(jsonb_build_array(t.relrowsecurity,t.relforcerowsecurity,coalesce(t.relacl::text,''),pg_get_userbyid(t.relowner),
 (select jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=t.oid and a.attnum>0 and not a.attisdropped),
 (select jsonb_agg(jsonb_build_array(r,p,has_table_privilege(r,t.oid,p)) order by r,p) from unnest(array['anon','authenticated']) r cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p))::text) as fingerprint from t
 union all select 'function',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',md5(jsonb_build_array(pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),coalesce(p.proacl::text,''),has_function_privilege('anon',p.oid,'EXECUTE'),has_function_privilege('authenticated',p.oid,'EXECUTE'))::text) from pg_proc p join n on n.oid=p.pronamespace where p.prokind in ('f','p')
 union all select 'policy',schemaname||'.'||tablename||'.'||policyname,md5(row(permissive,roles,cmd,qual,with_check)::text) from pg_policies where schemaname in ('public','alnoor_internal')
 union all select 'trigger',t.nspname||'.'||t.relname||'.'||g.tgname,md5(jsonb_build_array(pg_get_triggerdef(g.oid),g.tgenabled)::text) from pg_trigger g join t on t.oid=g.tgrelid where not g.tgisinternal
 union all select 'index',schemaname||'.'||tablename||'.'||indexname,md5(indexdef) from pg_indexes where schemaname in ('public','alnoor_internal')
 union all select 'constraint',t.nspname||'.'||t.relname||'.'||k.conname,md5(jsonb_build_array(pg_get_constraintdef(k.oid),k.convalidated)::text) from pg_constraint k join t on t.oid=k.conrelid
)
select kind,count(*) as objects,md5(string_agg(name||':'||fingerprint,E'\n' order by name collate "C")) as fingerprint from objects group by kind order by kind;
