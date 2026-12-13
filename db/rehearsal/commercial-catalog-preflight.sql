-- Production catalog preflight, read-only. No application or auth user data.
-- Compare the returned definitions/fingerprints with the previously reviewed
-- hosted inventory. Counts alone never authorize execution.
begin transaction read only;
set local statement_timeout='15s';
select current_database() as database_name, current_setting('server_version') as server_version;
select n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity,
       md5(coalesce(c.relacl::text,'')) as acl_hash,
       md5(coalesce((select string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),''),E'\n' order by a.attnum)
         from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
         where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),'')) as columns_hash
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','alnoor_internal') and c.relkind in ('r','p')
order by 1,2;
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as signature,
       md5(pg_get_functiondef(p.oid)) as definition_hash,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_exec,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_exec
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','alnoor_internal') and p.prokind in ('f','p')
order by 1,2,3;
select schemaname,tablename,policyname,md5(row(permissive,roles,cmd,qual,with_check)::text) as policy_hash
from pg_policies where schemaname in ('public','alnoor_internal') order by 1,2,3;
select n.nspname,c.relname,t.tgname,md5(pg_get_triggerdef(t.oid)) as trigger_hash
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where not t.tgisinternal and n.nspname in ('public','alnoor_internal') order by 1,2,3;
select schemaname,tablename,indexname,md5(indexdef) as index_hash
from pg_indexes where schemaname in ('public','alnoor_internal') order by 1,2,3;
select n.nspname,c.relname,k.conname,md5(pg_get_constraintdef(k.oid)) as constraint_hash
from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','alnoor_internal') order by 1,2,3;
rollback;
