-- ALN-028: conservative proof of independence from catalog prices.
-- Only plain base-currency purchases/sales with integral positive quantities,
-- no posting/return/transfer and positive carrying costs. Treat all sales
-- on a day as occurring before that day's purchases, independent of tie order.
create or replace function alnoor_internal.closed_item_price_independent(c uuid,rid text,cutoff date,prior jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare q numeric; cost numeric; d record; l jsonb; n numeric; p numeric; day_sales numeric:=0; day_purchases numeric:=0; current_day text; typ text;
begin
  if prior is null or jsonb_typeof(prior->'openQty') is distinct from 'number'
     or jsonb_typeof(prior->'openCost') is distinct from 'number' then return false;end if;
  q:=(prior->>'openQty')::numeric;cost:=(prior->>'openCost')::numeric;
  if q<0 or q<>trunc(q) or q>1000000000 or cost<0 or cost>1000000000 or (q>0 and cost<0.01) then return false;end if;
  if exists(select 1 from public.records r where r.company_id=c and r.kind='transfers' and not r.deleted
      and r.data->'lines' @> jsonb_build_array(jsonb_build_object('item',rid))
      and (r.data->>'date' is null or r.data->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or r.data->>'date'<=cutoff::text)) then return false;end if;
  for d in select r.data data from public.records r where r.company_id=c and r.kind='invoices' and not r.deleted
     and r.data->'lines' @> jsonb_build_array(jsonb_build_object('item',rid))
     and (r.data->>'date' is null or r.data->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or r.data->>'date'<=cutoff::text)
     order by r.data->>'date',r.id
  loop
    if coalesce(d.data->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char((d.data->>'date')::date,'YYYY-MM-DD')<>d.data->>'date' then return false;end if;
    typ:=d.data->>'type';
    if typ is null or typ not in ('sale','purchase') or coalesce(d.data->>'cur','base')<>'base'
      or d.data ?| array['costPosting','returnOf'] or jsonb_typeof(d.data->'lines') is distinct from 'array' then return false;end if;
    if typ='purchase' and (coalesce(d.data->>'discount','0') not in ('0','0.0','0.00','') or coalesce(d.data->>'addition','0') not in ('0','0.0','0.00','')) then return false;end if;
    if current_day is distinct from d.data->>'date' then
      if day_sales>q then return false;end if;
      q:=q-day_sales+day_purchases;
      if q>1000000000000 then return false;end if;
      day_sales:=0;day_purchases:=0;current_day:=d.data->>'date';
    end if;
    for l in select value from jsonb_array_elements(d.data->'lines') loop
      -- Every purchase line affects the gross and discount allocation.
      if typ='sale' and l->>'item' is distinct from rid then continue;end if;
      if jsonb_typeof(l->'qty') is distinct from 'number' or jsonb_typeof(l->'price') is distinct from 'number' then return false;end if;
      n:=(l->>'qty')::numeric;p:=(l->>'price')::numeric;
      if n<=0 or n<>trunc(n) or n>1000000000 or p<0.01 or p>1000000000 then return false;end if;
      if l->>'item'=rid then
        if typ='sale' then day_sales:=day_sales+n;else day_purchases:=day_purchases+n;end if;
      end if;
    end loop;
  end loop;
  return day_sales<=q;
exception when data_exception then return false;
end $$;
revoke all on function alnoor_internal.closed_item_price_independent(uuid,text,date,jsonb) from public,anon,authenticated;

-- ALN-027: conservative candidate, NOT a historical cost migration.
-- While a closed sale or sale return has no verified immutable cost posting,
-- protect its catalog cost inputs. Do not silently classify estimates as actual.
create or replace function alnoor_internal.guard_closed_legacy_prices()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c uuid; k text; rid text; prior jsonb; proposed jsonb; cutoff date;
begin
  if tg_op='DELETE' then c:=old.company_id;k:=old.kind;rid:=old.id;
  else c:=new.company_id;k:=new.kind;rid:=new.id;end if;
  if k<>'items' then
    if tg_op='DELETE' then return old;else return new;end if;
  end if;
  perform 1 from public.companies where id=c for share;
  select p.closed_through into cutoff from public.company_periods p where p.company_id=c;
  if cutoff is null then
    if tg_op='DELETE' then return old;else return new;end if;
  end if;
  if tg_op<>'INSERT' and not old.deleted then prior:=old.data;end if;
  if tg_op<>'DELETE' and not new.deleted then proposed:=new.data;end if;
  if tg_op='INSERT' then
    select r.data into prior from public.records r where r.company_id=c and r.kind='items' and r.id=rid and not r.deleted;
  end if;
  if prior is not null and proposed is not null
     and prior->'buyPrice' is not distinct from proposed->'buyPrice'
     and prior->'sellPrice' is not distinct from proposed->'sellPrice' then return new;end if;
  if exists (
    select 1 from public.records r
    where r.company_id=c and r.kind='invoices' and not r.deleted
      and r.data->>'type' in ('sale','saleReturn')
      and r.data->>'date'<=cutoff::text
      and jsonb_typeof(r.data->'lines')='array'
      and r.data->'lines' @> jsonb_build_array(jsonb_build_object('item',rid))
      -- The server does not independently verify the client's posting key.
      -- Restrict prices for ALL historical sales until a stronger verifier exists.
  ) then
    if tg_op<>'DELETE' and prior is not null and proposed is not null
      and prior->'openQty' is not distinct from proposed->'openQty'
      and prior->'openCost' is not distinct from proposed->'openCost'
      and alnoor_internal.closed_item_price_independent(c,rid,cutoff,prior) then return new;end if;
    raise exception 'سعر مادة مرتبطة بفترة مقفلة يحتاج مراجعة التكلفة التاريخية' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old;else return new;end if;
end $$;
revoke all on function alnoor_internal.guard_closed_legacy_prices() from public,anon,authenticated;
drop trigger if exists aln027_closed_legacy_prices on public.records;
create trigger aln027_closed_legacy_prices before insert or update or delete on public.records
for each row execute function alnoor_internal.guard_closed_legacy_prices();
