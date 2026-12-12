-- ALN-008 candidate. Apply after aln007-security-hardening.sql.
-- Tested only in a rolled-back QA transaction. Not approved for deployment.
begin;
set local lock_timeout='3s';
create or replace function public.take_no(p_company uuid,p_key text,p_min bigint default 0) returns bigint language plpgsql security definer set search_path='' as $f$
declare v bigint; rep_name text; collector boolean;
begin
  if not public.is_member(p_company) then raise exception 'not a member' using errcode='42501'; end if;
  if p_key is null or char_length(p_key) not between 1 and 200 or coalesce(p_min,0) not between 0 and 999999998 then raise exception 'invalid document counter' using errcode='22023'; end if;
  if not public.is_owner(p_company) then
    select name into rep_name from public.collectors where company_id=p_company and user_id=auth.uid();
    collector:=found;
    if not collector then
      select nullif(btrim(name),'') into rep_name from public.pos_requests where company_id=p_company and user_id=auth.uid() and approved;
      if not found then select email into rep_name from auth.users where id=auth.uid(); end if;
    end if;
    if rep_name is null or (p_key <> 'receipt@'||rep_name and (collector or p_key <> 'sale@'||rep_name)) then
      raise exception 'counter not assigned to representative' using errcode='42501';
    end if;
  end if;
  insert into public.counters(company_id,key,n) values(p_company,p_key,coalesce(p_min,0)+1)
  on conflict(company_id,key) do update set n=greatest(public.counters.n,coalesce(p_min,0))+1
  where public.counters.n<999999999
  returning n into v;
  if v is null then raise exception 'document counter exhausted' using errcode='22023'; end if;
  return v;
end $f$;
create or replace function alnoor_internal.guard_rep_document_refs() returns trigger
language plpgsql security definer set search_path='' as $f$
declare l jsonb; account_ref text;
begin
  if new.deleted or new.kind not in ('invoices','vouchers') or public.is_owner(new.company_id) then return new; end if;
  if new.data is null or new.data->>'id' is distinct from new.id then
    raise exception 'invalid document identity' using errcode='42501';
  end if;
  if new.kind='invoices' then
    for l in select * from jsonb_array_elements(new.data->'lines') loop
      if not exists(select 1 from public.records r where r.company_id=new.company_id and r.kind='items' and r.id=l->>'item' and not r.deleted) then
        raise exception 'unknown invoice item' using errcode='42501';
      end if;
    end loop;
    account_ref:=nullif(new.data->>'party','');
    if new.data->>'pay'='credit' and account_ref is null then
      raise exception 'credit invoice requires account' using errcode='42501';
    end if;
  else
    account_ref:=nullif(new.data->>'acc','');
    if account_ref is null then raise exception 'receipt requires account' using errcode='42501'; end if;
  end if;
  if account_ref is not null and not exists(select 1 from public.records r where r.company_id=new.company_id and r.kind='accounts' and r.id=account_ref and not r.deleted and coalesce(r.data->>'group','false')<>'true') then
    raise exception 'unknown document account' using errcode='42501';
  end if;
  return new;
end $f$;
revoke all on function alnoor_internal.guard_rep_document_refs() from public, anon, authenticated;
drop trigger if exists aln008_guard_rep_document_refs on public.records;
create trigger aln008_guard_rep_document_refs before insert or update on public.records for each row execute function alnoor_internal.guard_rep_document_refs();
commit;
