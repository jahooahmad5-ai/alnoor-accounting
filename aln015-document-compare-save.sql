-- ALN-015 phase 1: atomic compare-and-save endpoint for financial documents.
-- Not sufficient on its own: clients must capture the edit base, use this RPC,
-- durably preserve conflicts, and legacy unconditional writes must be gated.
create or replace function public.save_document_if_current(
  p_company uuid, p_kind text, p_id text, p_data jsonb,
  p_deleted boolean, p_expected_updated_at timestamptz
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare cur public.records%rowtype; stamp timestamptz;
begin
  if auth.uid() is null or not public.is_member(p_company) or not public.company_active(p_company) then
    raise insufficient_privilege;
  end if;
  if p_kind is null or p_kind not in ('invoices','vouchers') or p_id is null or
     p_id !~ '^[A-Za-z0-9_-]{1,80}$' or p_deleted is null or
     (p_deleted and p_data is not null) or
     (not p_deleted and (jsonb_typeof(p_data) is distinct from 'object' or p_data->>'id' is distinct from p_id)) then
    raise exception 'invalid document request' using errcode='22023';
  end if;
  select r.* into cur from public.records r
    where r.company_id=p_company and r.kind=p_kind and r.id=p_id for update;
  if not found then
    if p_expected_updated_at is not null or p_deleted then
      return jsonb_build_object('status','conflict');
    end if;
    insert into public.records(company_id,kind,id,data,deleted)
      values(p_company,p_kind,p_id,p_data,false)
      on conflict(company_id,kind,id) do nothing returning updated_at into stamp;
    if found then return jsonb_build_object('status','saved','updated_at',stamp); end if;
    -- Concurrent create: never overwrite; exact retry may be acknowledged.
    select r.* into cur from public.records r
      where r.company_id=p_company and r.kind=p_kind and r.id=p_id for update;
    if not found then return jsonb_build_object('status','conflict'); end if;
  end if;
  if cur.data is not distinct from p_data and cur.deleted=p_deleted then
    return jsonb_build_object('status','unchanged','updated_at',cur.updated_at);
  end if;
  if p_expected_updated_at is null or cur.updated_at is distinct from p_expected_updated_at then
    return jsonb_build_object('status','conflict');
  end if;
  update public.records r set data=p_data,deleted=p_deleted
    where r.company_id=p_company and r.kind=p_kind and r.id=p_id
      and r.updated_at=p_expected_updated_at returning r.updated_at into stamp;
  if not found then return jsonb_build_object('status','conflict'); end if;
  return jsonb_build_object('status','saved','updated_at',stamp);
end $$;
revoke all on function public.save_document_if_current(uuid,text,text,jsonb,boolean,timestamptz) from public,anon;
grant execute on function public.save_document_if_current(uuid,text,text,jsonb,boolean,timestamptz) to authenticated;
