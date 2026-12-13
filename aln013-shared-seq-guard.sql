-- ALN-013: protect the shared offline document-counter snapshot from non-owner changes.
-- QA candidate; apply only after approval. Does not repair already-corrupted counters.
begin;
create or replace function alnoor_internal.aln013_guard_shared_seq()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); rep_name text; collector boolean; k text; v jsonb; n numeric; prior numeric; merged jsonb;
begin
  if new.kind <> 'seq' or actor is null or public.is_owner(new.company_id) then return new; end if;
  if not public.is_member(new.company_id) then raise exception 'not a member' using errcode='42501'; end if;
  if new.id <> 'main' or jsonb_typeof(new.data) is distinct from 'object' then
    raise exception 'invalid shared counter record' using errcode='22023';
  end if;
  select name into rep_name from public.collectors where company_id=new.company_id and user_id=actor;
  collector:=found;
  if not collector then
    select nullif(btrim(name),'') into rep_name from public.pos_requests where company_id=new.company_id and user_id=actor and approved;
    if not found then select email into rep_name from auth.users where id=actor; end if;
  end if;
  if rep_name is null then raise exception 'missing representative identity' using errcode='42501'; end if;
  merged:='{}'::jsonb;
  if tg_op='UPDATE' then merged:=coalesce(old.data,'{}'::jsonb); end if;
  for k,v in select key,value from jsonb_each(new.data) loop
    if k='receipt@'||rep_name or (not collector and k='sale@'||rep_name) then
      if jsonb_typeof(v) <> 'number' then raise exception 'invalid counter value' using errcode='22023'; end if;
      n:=(v #>> '{}')::numeric;
      if n<>trunc(n) or n<0 or n>999999999 then raise exception 'invalid counter value' using errcode='22023'; end if;
      prior:=0;
      if jsonb_typeof(merged->k)='number' then prior:=(merged->>k)::numeric; end if;
      merged:=jsonb_set(merged,array[k],to_jsonb(greatest(n,prior)),true);
    end if;
  end loop;
  new.data:=merged;
  return new;
end $$;
revoke all on function alnoor_internal.aln013_guard_shared_seq() from public,anon,authenticated;
create trigger aln013_guard_shared_seq before insert or update on public.records for each row execute function alnoor_internal.aln013_guard_shared_seq();
commit;
