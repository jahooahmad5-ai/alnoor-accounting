-- R8.4: server-origin snapshots; apply only AFTER R8.3 in isolated QA.
-- Existing client-created backup files remain downloadable, but cannot restore a linked ledger.
-- This migration is deliberately not activated on hosted databases.
begin;
revoke execute on function public.emergency_restore(uuid,uuid,bigint,text,text,jsonb) from public, anon, authenticated;

create table if not exists public.verified_restore_snapshots (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  generation bigint not null check (generation >= 0),
  records jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.verified_restore_requests (
  company_id uuid not null references public.companies(id) on delete cascade,
  request_id uuid not null,
  snapshot_id bigint not null,
  expected_generation bigint not null,
  actor uuid not null,
  result jsonb not null,
  primary key(company_id, request_id)
);
alter table public.verified_restore_snapshots enable row level security;
alter table public.verified_restore_requests enable row level security;
revoke all on public.verified_restore_snapshots, public.verified_restore_requests from public, anon, authenticated;

-- Capture the whole supported ledger from the server, not from caller-provided JSON.
create or replace function public.capture_verified_restore_snapshot(p_company uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare g bigint; payload jsonb; sid bigint;
begin
  if auth.uid() is null or not public.is_owner(p_company) or not public.company_active(p_company) then
    raise insufficient_privilege;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,830083));
  g := public.restore_generation(p_company);
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('kind',kind,'id',id,'data',data) order by kind,id)
    into payload from public.records
    where company_id=p_company and not deleted
      and kind in ('accounts','items','groups','invoices','vouchers','entries','transfers','settings');
  -- Conservative guard: require accounts, settings, and at least one business record.
  -- This is a server snapshot of the committed ledger, not proof of all offline device data.
  if payload is null or pg_catalog.jsonb_array_length(payload)>50000
     or not exists(select 1 from pg_catalog.jsonb_array_elements(payload) x where x->>'kind'='accounts')
     or not exists(select 1 from pg_catalog.jsonb_array_elements(payload) x where x->>'kind'='settings' and x->>'id'='main')
     or not exists(select 1 from pg_catalog.jsonb_array_elements(payload) x where x->>'kind' in ('items','invoices','vouchers','entries','transfers'))
     or exists(select 1 from pg_catalog.jsonb_array_elements(payload) x where pg_catalog.jsonb_typeof(x->'data') is distinct from 'object')
  then raise exception 'ALNOOR_BACKUP: incomplete or empty server ledger'; end if;
  insert into public.verified_restore_snapshots(company_id,generation,records)
    values(p_company,g,payload) returning id into sid;
  return sid;
end $$;

create or replace function public.list_verified_restore_snapshots(p_company uuid)
returns table(id bigint,generation bigint,created_at timestamptz,record_count integer)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_owner(p_company) then raise insufficient_privilege; end if;
  return query select s.id,s.generation,s.created_at,pg_catalog.jsonb_array_length(s.records)
    from public.verified_restore_snapshots s where s.company_id=p_company order by s.id desc;
end $$;

-- Only an immutable snapshot captured by the server can reach the old transactional restore implementation.
-- Request UUID makes an acknowledged or lost-response retry return the original result, without restoring twice.
create or replace function public.restore_verified_snapshot(
  p_company uuid,p_snapshot_id bigint,p_expected_generation bigint,
  p_request_id uuid,p_confirm_name text,p_reason text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.verified_restore_snapshots%rowtype;
        prior public.verified_restore_requests%rowtype; outcome jsonb;
begin
  if auth.uid() is null or not public.is_owner(p_company) or not public.company_active(p_company) then
    raise insufficient_privilege;
  end if;
  if p_request_id is null or p_expected_generation is null then raise exception 'ALNOOR_REQUEST_REQUIRED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,830083));
  select * into prior from public.verified_restore_requests r where r.company_id=p_company and r.request_id=p_request_id;
  if found then
    if prior.snapshot_id is distinct from p_snapshot_id or prior.expected_generation is distinct from p_expected_generation or prior.actor is distinct from auth.uid() then
      raise exception 'ALNOOR_REQUEST_MISMATCH';
    end if;
    return prior.result;
  end if;
  select * into s from public.verified_restore_snapshots v where v.company_id=p_company and v.id=p_snapshot_id;
  if not found then raise exception 'ALNOOR_VERIFIED_SNAPSHOT_REQUIRED'; end if;
  outcome := public.emergency_restore(p_company,p_company,p_expected_generation,p_confirm_name,p_reason,s.records);
  insert into public.verified_restore_requests(company_id,request_id,snapshot_id,expected_generation,actor,result)
    values(p_company,p_request_id,p_snapshot_id,p_expected_generation,auth.uid(),outcome);
  return outcome;
end $$;
revoke all on function public.capture_verified_restore_snapshot(uuid),public.list_verified_restore_snapshots(uuid),public.restore_verified_snapshot(uuid,bigint,bigint,uuid,text,text) from public,anon,authenticated;
grant execute on function public.capture_verified_restore_snapshot(uuid),public.list_verified_restore_snapshots(uuid),public.restore_verified_snapshot(uuid,bigint,bigint,uuid,text,text) to authenticated;
commit;
