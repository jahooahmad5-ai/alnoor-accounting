-- Mixed record batch keeps dependencies and financial documents in one transaction.
-- Required by the ALN-015 client; no automatic fallback to unconditional financial writes.
create or replace function public.save_records_if_current(p_company uuid,p_records jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare d jsonb; r jsonb; output jsonb; docs jsonb; conflicting jsonb;
begin
  if auth.uid() is null or not public.is_member(p_company) or not public.company_active(p_company) then
    raise insufficient_privilege;
  end if;
  if jsonb_typeof(p_records) is distinct from 'array' then raise exception 'invalid record batch' using errcode='22023'; end if;
  if jsonb_array_length(p_records)>10000 then raise exception 'record batch too large' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p_records) j where
       jsonb_typeof(j) is distinct from 'object' or j->>'kind' is null or j->>'kind' not in ('accounts','items','groups','settings','invoices','vouchers','entries','transfers','seq')
       or j->>'id' is null or char_length(j->>'id') not between 1 and 200
       or jsonb_typeof(j->'deleted') is distinct from 'boolean'
       or (not (j->>'deleted')::boolean and jsonb_typeof(j->'data') is distinct from 'object')
       or ((j->>'deleted')::boolean and coalesce(j->'data','null'::jsonb)<>'null'::jsonb))
     or exists(select 1 from jsonb_array_elements(p_records) j group by j->>'kind',j->>'id' having count(*)>1) then
    raise exception 'invalid or duplicate record' using errcode='22023';
  end if;
  begin
    for d in select j from jsonb_array_elements(p_records) with ordinality as x(j,n)
      where j->>'kind' in ('accounts','items','groups','settings') order by n
    loop
      insert into public.records(company_id,kind,id,data,deleted)
      values(p_company,d->>'kind',d->>'id',nullif(d->'data','null'::jsonb),(d->>'deleted')::boolean)
      on conflict(company_id,kind,id) do update set data=excluded.data,deleted=excluded.deleted;
    end loop;
    select coalesce(jsonb_agg(j order by n),'[]'::jsonb) into docs
      from jsonb_array_elements(p_records) with ordinality as x(j,n) where j->>'kind' in ('invoices','vouchers');
    r:=public.save_documents_if_current(p_company,docs);
    if r->>'status'='conflict' then conflicting:=r->'document'; raise exception 'mixed batch conflict' using errcode='P1502'; end if;
    output:=r->'documents';
    for d in select j from jsonb_array_elements(p_records) with ordinality as x(j,n)
      where j->>'kind' in ('entries','transfers','seq') order by n
    loop
      insert into public.records(company_id,kind,id,data,deleted)
      values(p_company,d->>'kind',d->>'id',nullif(d->'data','null'::jsonb),(d->>'deleted')::boolean)
      on conflict(company_id,kind,id) do update set data=excluded.data,deleted=excluded.deleted;
    end loop;
  exception when sqlstate 'P1502' then
    return jsonb_build_object('status','conflict','document',conflicting);
  end;
  return jsonb_build_object('status','saved','documents',output);
end $$;
revoke all on function public.save_records_if_current(uuid,jsonb) from public,anon;
grant execute on function public.save_records_if_current(uuid,jsonb) to authenticated;
