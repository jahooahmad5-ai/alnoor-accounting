-- Atomic financial-document batch: any conflict or permission error rolls back all rows.
-- Client rollout and legacy write gate are separate prerequisites.
create or replace function public.save_documents_if_current(p_company uuid,p_documents jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare d jsonb; r jsonb; result jsonb:='[]'; conflicting jsonb;
begin
  if auth.uid() is null or not public.is_member(p_company) or not public.company_active(p_company) then
    raise insufficient_privilege;
  end if;
  if jsonb_typeof(p_documents) is distinct from 'array' then raise exception 'invalid document batch' using errcode='22023'; end if;
  if jsonb_array_length(p_documents)>10000 then raise exception 'document batch too large' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p_documents) j group by j->>'kind',j->>'id' having count(*)>1) then
    raise exception 'duplicate document in batch' using errcode='22023';
  end if;
  begin
    -- Stable order reduces deadlocks across clients; invoices precede linked vouchers.
    for d in select j from jsonb_array_elements(p_documents) with ordinality as x(j,n)
      order by case j->>'kind' when 'invoices' then 0 else 1 end,n
    loop
      r:=public.save_document_if_current(p_company,d->>'kind',d->>'id',nullif(d->'data','null'::jsonb),
        (d->>'deleted')::boolean,(d->>'expected_updated_at')::timestamptz);
      if r->>'status'='conflict' then
        conflicting:=jsonb_build_object('kind',d->>'kind','id',d->>'id');
        raise exception 'document conflict' using errcode='P1501';
      end if;
      result:=result||jsonb_build_array(r||jsonb_build_object('kind',d->>'kind','id',d->>'id'));
    end loop;
  exception when sqlstate 'P1501' then
    return jsonb_build_object('status','conflict','document',conflicting);
  end;
  return jsonb_build_object('status','saved','documents',result);
end $$;
revoke all on function public.save_documents_if_current(uuid,jsonb) from public,anon;
grant execute on function public.save_documents_if_current(uuid,jsonb) to authenticated;
