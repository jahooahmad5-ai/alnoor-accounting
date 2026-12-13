-- R8.5 optional TOTP MFA. Apply only on isolated QA first.
-- Accounts without a verified factor keep the existing sign-in flow.
-- REST pre-request protects SECURITY DEFINER RPCs as well as ordinary tables.
BEGIN;
CREATE SCHEMA IF NOT EXISTS alnoor_auth_internal;
REVOKE ALL ON SCHEMA alnoor_auth_internal FROM PUBLIC;
GRANT USAGE ON SCHEMA alnoor_auth_internal TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION alnoor_auth_internal.session_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $f$
  SELECT CASE
    WHEN coalesce(auth.jwt()->>'role','') <> 'authenticated' THEN true
    WHEN auth.uid() IS NULL THEN false
    WHEN coalesce(auth.jwt()->>'aal','') = 'aal2' THEN true
    ELSE NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=auth.uid() AND f.status='verified')
  END
$f$;
REVOKE ALL ON FUNCTION alnoor_auth_internal.session_allowed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION alnoor_auth_internal.session_allowed() TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION alnoor_auth_internal.guard_request()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $f$ BEGIN
  IF NOT alnoor_auth_internal.session_allowed() THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE='ALNOOR_MFA_REQUIRED';
  END IF;
  PERFORM pg_catalog.set_config('alnoor.mfa_guard_active','1',true);
END $f$;
REVOKE ALL ON FUNCTION alnoor_auth_internal.guard_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION alnoor_auth_internal.guard_request() TO anon,authenticated,service_role;
-- Do not overwrite any existing unrelated API pre-request hook.
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_db_role_setting s
  JOIN pg_catalog.pg_roles r ON r.oid=s.setrole
  CROSS JOIN LATERAL unnest(s.setconfig) AS u(v)
  WHERE r.rolname='authenticator' AND u.v LIKE 'pgrst.db_pre_request=%'
    AND u.v <> 'pgrst.db_pre_request=alnoor_auth_internal.guard_request')
 THEN RAISE EXCEPTION 'Existing pre-request hook must be integrated first'; END IF;
END $guard$;
ALTER ROLE authenticator SET pgrst.db_pre_request='alnoor_auth_internal.guard_request';
-- RLS also protects direct table access through other APIs; never relax existing policies.
DO $rls$
DECLARE t record;
BEGIN
 FOR t IN SELECT n.nspname AS sch,c.relname AS tbl,c.relrowsecurity AS rls
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p') AND (n.nspname='public' OR (n.nspname='storage' AND c.relname='objects'))
 LOOP
  IF NOT t.rls THEN RAISE EXCEPTION 'RLS missing on %.%',t.sch,t.tbl; END IF;
  EXECUTE format('DROP POLICY IF EXISTS alnoor_mfa_session ON %I.%I',t.sch,t.tbl);
  EXECUTE format('CREATE POLICY alnoor_mfa_session ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT alnoor_auth_internal.session_allowed())) WITH CHECK ((SELECT alnoor_auth_internal.session_allowed()))',t.sch,t.tbl);
 END LOOP;
END $rls$;
-- Enrollment UI must see a real invocation of the hook, not just its definition.
CREATE OR REPLACE FUNCTION public.mfa_guard_ready()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $f$ SELECT coalesce(current_setting('alnoor.mfa_guard_active',true),'')='1' $f$;
REVOKE ALL ON FUNCTION public.mfa_guard_ready() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mfa_guard_ready() TO authenticated;
NOTIFY pgrst,'reload config';
NOTIFY pgrst,'reload schema';
COMMIT;
