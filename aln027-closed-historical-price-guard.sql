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
    raise exception 'سعر مادة مرتبطة بفترة مقفلة يحتاج مراجعة التكلفة التاريخية' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old;else return new;end if;
end $$;
revoke all on function alnoor_internal.guard_closed_legacy_prices() from public,anon,authenticated;
drop trigger if exists aln027_closed_legacy_prices on public.records;
create trigger aln027_closed_legacy_prices before insert or update or delete on public.records
for each row execute function alnoor_internal.guard_closed_legacy_prices();
