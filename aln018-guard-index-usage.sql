-- ALN-018: preserve guard semantics while matching existing partial indexes.
CREATE OR REPLACE FUNCTION public.guard_cost_posting()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare c uuid; rid text; prior jsonb; proposed jsonb; source jsonb; src_id text; item_id text; sold numeric; returned numeric; qty numeric;
metadata text[]:=array['note','waReq','waSent','waSkip','no','nl','previousNos','cp'];
begin
  if tg_op='DELETE' then
    c:=old.company_id; rid:=old.id; prior:=old.data;
    if old.kind<>'invoices' then return old; end if;
    -- Allow explicit company removal cascades, but no ordinary posted document deletion.
    if not exists(select 1 from public.companies where id=c) then return old; end if;
  else
    c:=new.company_id; rid:=new.id; proposed:=new.data;
    if new.kind<>'invoices' then return new; end if;
    if tg_op='UPDATE' then prior:=old.data;
    else select data into prior from public.records where company_id=c and kind='invoices' and id=rid; end if;
  end if;
  if (prior ? 'costPosting') or (exists(select 1 from public.records r where r.company_id=c and r.kind='invoices' and not r.deleted and r.data ? 'returnOf' and r.data->>'returnOf'=rid)
      or exists(select 1 from public.records r where r.company_id=c and r.kind='vouchers' and not r.deleted and r.data ? 'fxSettlement' and r.data->'fxSettlement'->>'invoiceId'=rid)) then
    if tg_op='DELETE' then raise exception 'posted or linked invoice cannot be deleted'; end if;
    if new.deleted or (prior-metadata) is distinct from (proposed-metadata) then raise exception 'posted or linked invoice financial fields are immutable'; end if;
    return new;
  end if;
  if tg_op='DELETE' then return old; end if;
  if not (coalesce(proposed,'{}'::jsonb) ?| array['costPosting','returnOf']) then return new; end if;
  if not public.is_owner(c) then raise insufficient_privilege; end if;
  if prior is not null then raise exception 'posting cannot be retrofitted to an existing invoice'; end if;
  if new.deleted or proposed->>'type' not in ('sale','saleReturn','purchaseReturn') or proposed->'costPosting'->>'version' is distinct from '1' 
    or jsonb_typeof(proposed->'lines') is distinct from 'array' or jsonb_typeof(proposed->'costPosting'->'costs') is distinct from 'array'
    or jsonb_array_length(proposed->'lines')<>jsonb_array_length(proposed->'costPosting'->'costs')
    or jsonb_array_length(proposed->'lines')=0
    or exists(select 1 from jsonb_array_elements(proposed->'costPosting'->'costs') x where jsonb_typeof(x)<>'number' or (x::text)::numeric<0)
    then raise exception 'invalid cost posting'; end if;
  if exists(select 1 from jsonb_array_elements(proposed->'lines') l
      where nullif(l->>'item','') is null or coalesce(public.jnum(l->>'qty'),0)<=0) then raise exception 'invalid posted quantity'; end if;
  if proposed->>'type' in ('saleReturn','purchaseReturn') then
    src_id:=proposed->>'returnOf';
    if src_id is null or src_id=rid then raise exception 'missing source sale'; end if;
    -- Serialize concurrent linked returns by locking the source sale.
    select data into source from public.records where company_id=c and kind='invoices' and id=src_id and not deleted for update;
    if source is null or source->>'type' is distinct from (case when proposed->>'type'='purchaseReturn' then 'purchase' else 'sale' end) or coalesce(source->>'party','')<>coalesce(proposed->>'party','')
      or coalesce(source->>'date','9999')>coalesce(proposed->>'date','') then raise exception 'invalid source sale'; end if;
    for item_id,qty in select l->>'item',sum(public.jnum(l->>'qty')) from jsonb_array_elements(proposed->'lines') l group by 1 loop
      select coalesce(sum(public.jnum(l->>'qty')),0) into sold from jsonb_array_elements(source->'lines') l where l->>'item'=item_id;
      select coalesce(sum(public.jnum(l->>'qty')),0) into returned from public.records r cross join lateral jsonb_array_elements(r.data->'lines') l
        where r.company_id=c and r.kind='invoices' and not r.deleted and r.id<>rid and r.data ? 'returnOf' and r.data->>'returnOf'=src_id and l->>'item'=item_id;
      if item_id is null or qty is null or qty<=0 or returned+qty>sold then raise exception 'return quantity exceeds original sale'; end if;
    end loop;
  elsif proposed ? 'returnOf' then raise exception 'invalid return link'; end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.guard_fx_settlement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare c uuid; rid text; prior jsonb; proposed jsonb; p jsonb; source jsonb; src_id text;
  source_rate numeric; cash_rate numeric; amount numeric; net numeric; paid numeric:=0; applied numeric:=0;
  remaining numeric; remaining_base numeric; expected numeric; v jsonb; x jsonb; typ text;
  metadata text[]:=array['note','waReq','waSent','waSkip','no','nl','previousNos'];
begin
  if tg_op='DELETE' then
    if old.kind<>'vouchers' then return old; end if;
    c:=old.company_id; rid:=old.id; prior:=old.data;
    if not exists(select 1 from public.companies where id=c) then return old; end if;
  else
    if new.kind<>'vouchers' then return new; end if;
    c:=new.company_id; rid:=new.id; proposed:=new.data;
    if tg_op='UPDATE' then prior:=old.data;
    else select data into prior from public.records where company_id=c and kind='vouchers' and id=rid; end if;
  end if;
  if (prior ? 'fxSettlement') or exists(select 1 from public.records r where r.company_id=c and r.kind='vouchers' and not r.deleted
        and r.data ? 'fxSettlement' and r.data->'fxSettlement'->>'invoiceId'=prior->>'inv') then
    if tg_op='DELETE' then raise exception 'settled voucher cannot be deleted'; end if;
    if new.deleted or (prior-metadata) is distinct from (proposed-metadata) then raise exception 'settled voucher financial fields are immutable'; end if;
    return new;
  end if;
  if tg_op='DELETE' then return old; end if;
  if proposed->>'inv' is not null and exists(select 1 from public.records r where r.company_id=c and r.kind='vouchers' and not r.deleted
      and r.data ? 'fxSettlement' and r.data->'fxSettlement'->>'invoiceId'=proposed->>'inv') then raise exception 'invoice already has explicit FX allocations'; end if;
  if not (coalesce(proposed,'{}'::jsonb) ? 'fxSettlement') then return new; end if;
  if not public.is_owner(c) then raise insufficient_privilege; end if;
  if prior is not null or new.deleted or proposed ? 'inv' then raise exception 'FX allocation must be a new independent voucher'; end if;
  p:=proposed->'fxSettlement'; src_id:=p->>'invoiceId';
  if p->>'version' is distinct from '1' or proposed->>'cur' is distinct from 'fx' then raise exception 'invalid FX allocation'; end if;
  select data into source from public.records where company_id=c and kind='invoices' and id=src_id and not deleted for update;
  if source is null or source->>'cur' is distinct from 'fx' or source->>'pay' is distinct from 'credit'
      or source->>'party' is distinct from proposed->>'acc' or source->>'date'>proposed->>'date'
      or source->>'type' not in ('sale','purchase') then raise exception 'invalid source invoice for FX'; end if;
  typ:=case when source->>'type'='sale' then 'receipt' else 'payment' end;
  source_rate:=public.jnum(source->>'rate'); cash_rate:=public.jnum(proposed->>'rate'); amount:=public.jnum(proposed->>'amount');
  if source_rate is null or source_rate<=0 or cash_rate is null or cash_rate<=0 or amount is null or amount<=0
      or proposed->>'type' is distinct from typ or proposed->>'acc'=proposed->>'cashAcc'
      or public.jnum(p->>'sourceRate') is distinct from source_rate or public.jnum(p->>'rate') is distinct from cash_rate
      or public.jnum(p->>'amount') is distinct from amount or p->>'acc' is distinct from proposed->>'acc'
      or p->>'cashAcc' is distinct from proposed->>'cashAcc' or p->>'type' is distinct from typ
      or p->>'date' is distinct from proposed->>'date' then raise exception 'invalid FX allocation values'; end if;
  select round(coalesce(sum(public.jnum(l->>'qty')*public.jnum(l->>'price')),0),2)
    -round(coalesce(public.jnum(source->>'discount'),0),2)+round(coalesce(public.jnum(source->>'addition'),0),2)
    into net from jsonb_array_elements(source->'lines') l;
  for v in select data from public.records where company_id=c and kind='vouchers' and not deleted and id<>rid
      and ((data ? 'inv' and data->>'inv'=src_id) or (data ? 'fxSettlement' and data->'fxSettlement'->>'invoiceId'=src_id)) loop
    x:=v->'fxSettlement';
    if x is null and (v->>'cur' is distinct from 'fx' or public.jnum(v->>'rate') is distinct from source_rate
       or v->>'acc' is distinct from source->>'party' or v->>'type' is distinct from typ) then raise exception 'ambiguous earlier settlement'; end if;
    paid:=paid+coalesce(public.jnum(v->>'amount'),0);
    applied:=applied+case when x is null then round(public.jnum(v->>'amount')*public.jnum(v->>'rate'),2)
      else coalesce(public.jnum(x->>'appliedBase'),0) end;
  end loop;
  remaining:=round(net-paid,2); remaining_base:=round(round(net*source_rate,2)-round(applied,2),2);
  if remaining_base<0 or amount>remaining then raise exception 'FX settlement exceeds invoice balance'; end if;
  expected:=least(remaining_base,case when amount=remaining then remaining_base else round(amount*source_rate,2) end);
  if public.jnum(p->>'appliedBase') is distinct from expected then raise exception 'incorrect carrying amount'; end if;
  if not exists(select 1 from public.records where company_id=c and kind='accounts' and id='fxGain' and not deleted and data->>'type'='revenue')
      or not exists(select 1 from public.records where company_id=c and kind='accounts' and id='fxLoss' and not deleted and data->>'type'='expense') then
    raise exception 'FX accounts not configured';
  end if;
  return new;
end $function$
;
