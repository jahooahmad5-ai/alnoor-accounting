-- ALN-007 candidate, QA only until separately approved.
-- Requires alnoor_internal to remain outside PostgREST exposed schemas.
-- Apply after the existing Supabase schema; do not run on production without approval.
begin;
set local lock_timeout='3s';
create schema if not exists alnoor_internal;
revoke all on schema alnoor_internal from public, anon;
grant usage on schema alnoor_internal to authenticated;
create or replace function alnoor_internal.pos_slot_available(c uuid) returns boolean language sql stable security definer set search_path='' as $f$
select auth.uid() is not null and (select count(*) from public.pos_requests where company_id=c and not approved)<20;
$f$;
revoke all on function alnoor_internal.pos_slot_available(uuid) from public, anon;
grant execute on function alnoor_internal.pos_slot_available(uuid) to authenticated;
alter policy pos_req_insert on public.pos_requests with check (user_id=(select auth.uid()) and approved=false and alnoor_internal.pos_slot_available(company_id));
create or replace function public.pending_pos(c uuid) returns integer language sql stable security definer set search_path='' as $f$
select case when public.is_owner(c) then (select count(*)::integer from public.pos_requests where company_id=c and not approved) else 0 end;
$f$;
create or replace function public.take_no(p_company uuid,p_key text,p_min bigint default 0) returns bigint language plpgsql security definer set search_path='' as $f$
declare v bigint;
begin
  if not public.is_member(p_company) then raise exception 'not a member' using errcode='42501'; end if;
  if p_key is null or char_length(p_key) not between 1 and 200 or coalesce(p_min,0) not between 0 and 999999998 then raise exception 'invalid document counter' using errcode='22023'; end if;
  insert into public.counters(company_id,key,n) values(p_company,p_key,coalesce(p_min,0)+1)
  on conflict(company_id,key) do update set n=greatest(public.counters.n,coalesce(p_min,0))+1
  where public.counters.n<999999999
  returning n into v;
  if v is null then raise exception 'document counter exhausted' using errcode='22023'; end if;
  return v;
end $f$;
alter function public.touch_record() set search_path='';
alter function public.touch_collector() set search_path='';
alter function public.jnum(text) set search_path='';
alter function public.guard_record_identity() set search_path='';
commit;
