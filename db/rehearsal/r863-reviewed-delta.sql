-- REHEARSAL ONLY. Do not execute on a hosted or production database.
-- Derived from pinned R8.6.3 sources, no full schema replay or scheduled jobs.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
do $$ begin
  if current_database() <> 'r8_candidate' or current_setting('alnoor.rehearsal',true) is distinct from 'isolated-ci-only' then
    raise exception 'REHEARSAL ONLY: migration prohibited';
  end if;
end $$;

-- Existing tables: only missing indexes, changed functions/policy.
create index if not exists records_sync_cursor_idx on public.records (company_id, updated_at, kind, id);
create index if not exists records_return_source_idx on public.records (company_id, (data->>'returnOf')) where kind='invoices' and not deleted and data ? 'returnOf';
create index if not exists records_fx_source_idx on public.records (company_id, (data->'fxSettlement'->>'invoiceId')) where kind='vouchers' and not deleted and data ? 'fxSettlement';
create index if not exists records_voucher_invoice_idx on public.records (company_id, (data->>'inv')) where kind='vouchers' and not deleted and data ? 'inv';

create or replace function public.rep_can_write(c uuid, k text, d jsonb) returns boolean
language plpgsql security definer stable set search_path = public as $$
declare cn text; ca text[]; coll boolean; g numeric := 0; q numeric; pr numeric; l jsonb; disc numeric; extra numeric;
begin
  if not public.is_member(c) then return false; end if;
  select name, accounts into cn, ca from public.collectors where company_id = c and user_id = auth.uid();
  coll := found;
  if k = 'seq' then return true; end if;
  -- Use the approved server-side identity, never an arbitrary name supplied by the device.
  -- Legacy email-based members use their account email.
  if not coll then
    select nullif(btrim(name), '') into cn from public.pos_requests
      where company_id = c and user_id = auth.uid() and approved;
    if not found then
      select email into cn from auth.users where id = auth.uid();
    end if;
  end if;
  if cn is null or d is null or d->>'rep' is distinct from cn then return false; end if;
  -- Names are still stored on legacy documents. Reject ambiguous identities until
  -- a separately tested history migration can eliminate name-based ownership.
  if exists (select 1 from public.pos_requests p join public.members m
      on m.company_id=p.company_id and m.user_id=p.user_id
      where p.company_id=c and p.approved and p.user_id<>auth.uid() and btrim(p.name)=cn)
    or exists (select 1 from public.collectors x where x.company_id=c
      and x.user_id<>auth.uid() and btrim(x.name)=cn)
    or exists (select 1 from public.members m join auth.users u on u.id=m.user_id
      where m.company_id=c and m.user_id<>auth.uid() and u.email=cn
      and not exists (select 1 from public.pos_requests p where p.company_id=c and p.user_id=m.user_id and p.approved)
      and not exists (select 1 from public.collectors x where x.company_id=c and x.user_id=m.user_id))
  then return false; end if;
  if coalesce(d->>'cur', 'base') not in ('base', 'fx') then return false; end if;
  if d->>'cur' = 'fx' and coalesce(public.jnum(d->>'rate'), 0) <= 0 then return false; end if;
  if k = 'vouchers' then
    if d->>'type' is distinct from 'receipt' or coalesce(public.jnum(d->>'amount'), 0) <= 0 then return false; end if;
    if coll and not coalesce(d->>'acc' = any(ca), false) then return false; end if;
    return exists (select 1 from public.records r where r.company_id = c and r.kind = 'accounts' and r.id = d->>'cashAcc' and not r.deleted and r.data->>'repBox' = d->>'rep'
      and (
        (r.data->>'repBoxUserId'=auth.uid()::text and not exists (
          select 1 from public.records b where b.company_id=c and b.kind='accounts' and not b.deleted
            and b.id<>r.id and b.data->>'repBoxUserId'=auth.uid()::text))
        or (nullif(r.data->>'repBoxUserId','') is null and not exists (
          select 1 from public.records b where b.company_id=c and b.kind='accounts' and not b.deleted
            and b.id<>r.id and (b.data->>'repBoxUserId'=auth.uid()::text or b.data->>'repBox'=cn)))
      ));
  end if;
  if k = 'invoices' then
    if coll or d->>'type' is distinct from 'sale' or jsonb_typeof(d->'lines') is distinct from 'array' then return false; end if;
    if jsonb_array_length(d->'lines') = 0 then return false; end if;
    for l in select * from jsonb_array_elements(d->'lines') loop
      q := public.jnum(l->>'qty'); pr := public.jnum(l->>'price');
      if q is null or q <= 0 or pr is null or pr < 0 then return false; end if;
      g := g + q * pr;
    end loop;
    disc := case when coalesce(d->>'discount', '') = '' then 0 else public.jnum(d->>'discount') end;
    extra := case when coalesce(d->>'addition', '') = '' then 0 else public.jnum(d->>'addition') end;
    if disc is null or extra is null or disc < 0 or extra < 0 or disc > g + extra + 0.001 then return false; end if;
    if d->>'pay' = 'cash' then
      return exists (select 1 from public.records r where r.company_id = c and r.kind = 'accounts' and r.id = d->>'cashAcc' and not r.deleted and r.data->>'repBox' = d->>'rep'
      and (
        (r.data->>'repBoxUserId'=auth.uid()::text and not exists (
          select 1 from public.records b where b.company_id=c and b.kind='accounts' and not b.deleted
            and b.id<>r.id and b.data->>'repBoxUserId'=auth.uid()::text))
        or (nullif(r.data->>'repBoxUserId','') is null and not exists (
          select 1 from public.records b where b.company_id=c and b.kind='accounts' and not b.deleted
            and b.id<>r.id and (b.data->>'repBoxUserId'=auth.uid()::text or b.data->>'repBox'=cn)))
      ));
    end if;
    return d->>'pay' = 'credit';
  end if;
  return false;
end $$;
revoke execute on function public.can_read(uuid, text, text, jsonb) from public, anon;
revoke execute on function public.rep_can_write(uuid, text, jsonb) from public, anon;
grant execute on function public.can_read(uuid, text, text, jsonb) to authenticated;
grant execute on function public.rep_can_write(uuid, text, jsonb) to authenticated;

create or replace function public.pending_rejects(c uuid) returns integer
language sql security definer stable set search_path = public as $$
  select case when public.is_member(c) or public.is_owner(c)
    then (select count(*)::integer from public.rejected_edits where company_id = c)
    else 0 end;
$$;
revoke execute on function public.pending_rejects(uuid) from public, anon;
grant execute on function public.pending_rejects(uuid) to authenticated;
drop policy if exists rejected_insert on public.rejected_edits;

drop policy if exists pos_req_delete on public.pos_requests;
create policy pos_req_delete on public.pos_requests for delete to authenticated
  using ((user_id = auth.uid() and not approved) or exists (select 1 from public.companies c where c.id = company_id and c.owner = auth.uid()));

create or replace function public.company_active(c uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select case when public.is_member(c) or public.is_owner(c)
    then coalesce((select paid_until is null or paid_until > now() from public.companies where id = c), false)
    else false end;
$$;
revoke execute on function public.company_active(uuid) from public, anon;
grant execute on function public.company_active(uuid) to authenticated;

-- Additive feature foundations, default inactive. No activation or history backfill.
-- ===================== سجل تدقيق محاسبي (إضافي، بلا تعديل للسجلات القديمة) =====================
-- يسجل فقط التغييرات الفعلية بعد التفعيل، ولا يعيد كتابة أي مستند سابق.
create table if not exists public.record_audit (
  audit_id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null,
  record_id text not null,
  operation text not null check (operation in ('insert','update','delete')),
  old_data jsonb,
  new_data jsonb,
  old_deleted boolean,
  new_deleted boolean,
  actor uuid,
  changed_at timestamptz not null default clock_timestamp()
);
create index if not exists record_audit_company_idx on public.record_audit(company_id, changed_at desc);
alter table public.record_audit enable row level security;
revoke all on public.record_audit from public, anon, authenticated;
grant select on public.record_audit to authenticated;
drop policy if exists audit_owner_read on public.record_audit;
create policy audit_owner_read on public.record_audit for select to authenticated
  using (public.is_owner(company_id));

create or replace function public.audit_financial_record() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $audit$
begin
  if tg_op = 'DELETE' then
    -- A company deletion cascades its audit data; do not recreate it.
    if old.kind in ('invoices','vouchers','entries','transfers')
      and exists (select 1 from public.companies where id=old.company_id) then
      insert into public.record_audit(company_id,kind,record_id,operation,old_data,old_deleted,actor)
        values(old.company_id,old.kind,old.id,'delete',old.data,old.deleted,auth.uid());
    end if;
    return old;
  end if;
  if new.kind not in ('invoices','vouchers','entries','transfers') then return new; end if;
  if tg_op = 'INSERT' then
    insert into public.record_audit(company_id,kind,record_id,operation,new_data,new_deleted,actor)
      values(new.company_id,new.kind,new.id,'insert',new.data,new.deleted,auth.uid());
  elsif old.data is distinct from new.data or old.deleted is distinct from new.deleted
        or old.company_id is distinct from new.company_id or old.kind is distinct from new.kind or old.id is distinct from new.id then
    insert into public.record_audit(company_id,kind,record_id,operation,old_data,new_data,old_deleted,new_deleted,actor)
      values(new.company_id,new.kind,new.id,case when new.deleted and not old.deleted then 'delete' else 'update' end,
             old.data,new.data,old.deleted,new.deleted,auth.uid());
  end if;
  return new;
end $audit$;
revoke execute on function public.audit_financial_record() from public, anon, authenticated;
drop trigger if exists records_audit on public.records;
create trigger records_audit after insert or update or delete on public.records
  for each row execute function public.audit_financial_record();

-- ===================== إقفال اختياري للفترات (غير مفعّل لأي شركة افتراضياً) =====================
-- لا يُرحّل أو يعدّل أي رصيد تاريخي. الإقفال يطبق فقط عند قرار صريح من مالك الشركة.
create table if not exists public.company_periods (
  company_id uuid primary key references public.companies(id) on delete cascade,
  closed_through date not null,
  closed_by uuid,
  closed_at timestamptz not null default clock_timestamp()
);
alter table public.company_periods enable row level security;
revoke all on public.company_periods from public, anon, authenticated;
grant select on public.company_periods to authenticated;
drop policy if exists period_owner_read on public.company_periods;
create policy period_owner_read on public.company_periods for select to authenticated
  using (public.is_owner(company_id));

create or replace function public.close_accounting_period(p_company uuid, p_through date) returns date
language plpgsql security definer set search_path = pg_catalog, public as $period$
declare previous date;
begin
  if not public.is_owner(p_company) then raise exception 'فقط مالك الشركة يستطيع إقفال الفترة'; end if;
  if p_through is null or p_through > current_date then raise exception 'تاريخ إقفال غير صالح'; end if;
  -- Serialize closing against financial record writes for this company.
  perform 1 from public.companies where id=p_company for update;
  select closed_through into previous from public.company_periods where company_id=p_company;
  if previous is not null and p_through < previous then raise exception 'لا يمكن فتح فترة مقفلة بهذه العملية'; end if;
  insert into public.company_periods(company_id,closed_through,closed_by)
    values(p_company,p_through,auth.uid())
  on conflict (company_id) do update set closed_through=excluded.closed_through,
    closed_by=excluded.closed_by, closed_at=clock_timestamp();
  return p_through;
end $period$;
revoke execute on function public.close_accounting_period(uuid,date) from public, anon;
grant execute on function public.close_accounting_period(uuid,date) to authenticated;

create or replace function public.check_accounting_period(c uuid, k text, d jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public as $period$
declare cutoff date; docdate date;
begin
  if k not in ('invoices','vouchers','entries','transfers') then return; end if;
  perform 1 from public.companies where id=c for share;
  select closed_through into cutoff from public.company_periods where company_id=c;
  if cutoff is null then return; end if;
  if d is null or coalesce(d->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'تاريخ المستند غير صالح — الفترة المالية مقفلة';
  end if;
  docdate := (d->>'date')::date;
  if docdate <= cutoff then raise exception 'الفترة المالية مقفلة حتى %', cutoff; end if;
end $period$;
revoke execute on function public.check_accounting_period(uuid,text,jsonb) from public, anon, authenticated;

create or replace function public.guard_accounting_period() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $period$
begin
  if tg_op = 'DELETE' then
    perform public.check_accounting_period(old.company_id,old.kind,old.data);
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.company_id is not distinct from new.company_id and old.kind is not distinct from new.kind
      and old.id is not distinct from new.id and old.data is not distinct from new.data
      and old.deleted is not distinct from new.deleted then return new; end if;
    perform public.check_accounting_period(old.company_id,old.kind,old.data);
  end if;
  -- PostgreSQL runs BEFORE INSERT even for ON CONFLICT DO UPDATE.
  -- Repeated synchronization of an identical closed document is not a modification.
  if tg_op = 'INSERT' and exists (
    select 1 from public.records r where r.company_id=new.company_id and r.kind=new.kind and r.id=new.id
      and r.data is not distinct from new.data and r.deleted is not distinct from new.deleted
  ) then return new; end if;
  -- A soft delete is checked against the old document above, rather than its null tombstone.
  if not new.deleted then perform public.check_accounting_period(new.company_id,new.kind,new.data); end if;
  return new;
end $period$;
revoke execute on function public.guard_accounting_period() from public, anon, authenticated;
drop trigger if exists records_period_guard on public.records;
create trigger records_period_guard before insert or update or delete on public.records
  for each row execute function public.guard_accounting_period();


-- ===================== ضوابط إضافية اختيارية (غير مفعّلة افتراضياً) =====================
create table if not exists public.company_write_controls (
  company_id uuid primary key references public.companies(id) on delete cascade,
  review_prices boolean not null default false,
  changed_by uuid,
  changed_at timestamptz not null default clock_timestamp()
);
alter table public.company_write_controls enable row level security;
revoke all on public.company_write_controls from public, anon, authenticated;
grant select on public.company_write_controls to authenticated;
drop policy if exists write_controls_owner_read on public.company_write_controls;
create policy write_controls_owner_read on public.company_write_controls for select to authenticated
  using(public.is_owner(company_id));

create or replace function public.set_price_review(p_company uuid,p_enabled boolean) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $review$
begin
  if not public.is_owner(p_company) or p_enabled is null then raise insufficient_privilege; end if;
  insert into public.company_write_controls(company_id,review_prices,changed_by)
    values(p_company,p_enabled,auth.uid())
  on conflict(company_id) do update set review_prices=excluded.review_prices,changed_by=excluded.changed_by,changed_at=clock_timestamp();
  return p_enabled;
end $review$;
revoke execute on function public.set_price_review(uuid,boolean) from public,anon;
grant execute on function public.set_price_review(uuid,boolean) to authenticated;

-- Validate against the server's CURRENT catalog. This does not claim that an offline
-- sale was invalid at the time of sale. A rejected record is retained in the review
-- queue by the upgraded client, and the owner may approve it unchanged.
create or replace function public.check_rep_price(c uuid,d jsonb) returns boolean
language plpgsql security definer stable set search_path=pg_catalog,public as $review$
declare l jsonb; gross numeric:=0; qty numeric; price numeric; rate numeric; discount numeric; addition numeric; factor numeric; sp numeric;
begin
  if jsonb_typeof(d->'lines') is distinct from 'array' or jsonb_array_length(d->'lines')=0 then return false; end if;
  rate:=case when d->>'cur'='fx' then public.jnum(d->>'rate') else 1 end;
  if rate is null or rate<=0 then return false; end if;
  for l in select * from jsonb_array_elements(d->'lines') loop
    qty:=public.jnum(l->>'qty'); price:=public.jnum(l->>'price');
    if qty is null or qty<=0 or price is null or price<0 then return false; end if;
    gross:=gross+qty*price;
  end loop;
  discount:=coalesce(public.jnum(d->>'discount'),0); addition:=coalesce(public.jnum(d->>'addition'),0);
  factor:=case when gross>0 then (gross-discount+addition)/gross else 1 end;
  for l in select * from jsonb_array_elements(d->'lines') loop
    select public.jnum(r.data->>'sellPrice') into sp from public.records r
      where r.company_id=c and r.kind='items' and r.id=l->>'item' and not r.deleted;
    if not found then return false; end if;
    if sp>0 then
      price:=public.jnum(l->>'price')*rate;
      if price>round(sp*1.15,2)+0.001 or round(price*factor,2)<round(sp*0.85,2)-0.001 then return false; end if;
    end if;
  end loop;
  return true;
exception when others then return false;
end $review$;
revoke execute on function public.check_rep_price(uuid,jsonb) from public,anon,authenticated;

create or replace function public.guard_price_review() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $review$
declare prior jsonb;
begin
  if new.kind<>'invoices' or new.deleted or new.data->>'type' is distinct from 'sale' or public.is_owner(new.company_id) then return new; end if;
  if not exists(select 1 from public.company_write_controls where company_id=new.company_id and review_prices) then return new; end if;
  if tg_op='UPDATE' then prior:=old.data;
  else select data into prior from public.records where company_id=new.company_id and kind=new.kind and id=new.id and not deleted; end if;
  -- Metadata-only edits and identical retries are not new pricing decisions.
  if prior is not null and jsonb_build_array(prior->'lines',prior->'cur',prior->'rate',prior->'discount',prior->'addition')
    is not distinct from jsonb_build_array(new.data->'lines',new.data->'cur',new.data->'rate',new.data->'discount',new.data->'addition') then return new; end if;
  if not public.check_rep_price(new.company_id,new.data) then
    raise exception using errcode='42501',message='price review: current catalog differs; manager review required';
  end if;
  return new;
end $review$;
revoke execute on function public.guard_price_review() from public,anon,authenticated;
drop trigger if exists records_price_review on public.records;
create trigger records_price_review before insert or update on public.records for each row execute function public.guard_price_review();

-- Prevent old or untrusted clients from rewriting a posted cost or the source of a linked return.
-- This guard is dormant for all documents that have no posting/return linkage.
create or replace function public.guard_cost_posting() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $cost$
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
  if (prior ? 'costPosting') or exists(select 1 from public.records r where r.company_id=c and not r.deleted
      and ((r.kind='invoices' and r.data->>'returnOf'=rid) or (r.kind='vouchers' and r.data->'fxSettlement'->>'invoiceId'=rid))) then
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
        where r.company_id=c and r.kind='invoices' and not r.deleted and r.id<>rid and r.data->>'returnOf'=src_id and l->>'item'=item_id;
      if item_id is null or qty is null or qty<=0 or returned+qty>sold then raise exception 'return quantity exceeds original sale'; end if;
    end loop;
  elsif proposed ? 'returnOf' then raise exception 'invalid return link'; end if;
  return new;
end $cost$;
revoke execute on function public.guard_cost_posting() from public,anon,authenticated;
drop trigger if exists records_cost_posting on public.records;
create trigger records_cost_posting before insert or update or delete on public.records for each row execute function public.guard_cost_posting();

-- Record keys are immutable; a change of identity must never bypass document guards.
create or replace function public.guard_record_identity() returns trigger
language plpgsql as $identity$
begin
  if (new.company_id,new.kind,new.id) is distinct from (old.company_id,old.kind,old.id) then
    raise exception 'record identity is immutable';
  end if;
  return new;
end $identity$;
revoke execute on function public.guard_record_identity() from public,anon,authenticated;
drop trigger if exists records_identity on public.records;
create trigger records_identity before update on public.records for each row execute function public.guard_record_identity();

-- Explicit foreign-currency allocations: only new owner-created vouchers. Source and
-- previously allocated carrying values are checked under a lock, not trusted from a device.
create or replace function public.guard_fx_settlement() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $fx$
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
        and r.data->'fxSettlement'->>'invoiceId'=prior->>'inv') then
    if tg_op='DELETE' then raise exception 'settled voucher cannot be deleted'; end if;
    if new.deleted or (prior-metadata) is distinct from (proposed-metadata) then raise exception 'settled voucher financial fields are immutable'; end if;
    return new;
  end if;
  if tg_op='DELETE' then return old; end if;
  if proposed->>'inv' is not null and exists(select 1 from public.records r where r.company_id=c and r.kind='vouchers' and not r.deleted
      and r.data->'fxSettlement'->>'invoiceId'=proposed->>'inv') then raise exception 'invoice already has explicit FX allocations'; end if;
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
      and (data->>'inv'=src_id or data->'fxSettlement'->>'invoiceId'=src_id) loop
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
end $fx$;
revoke execute on function public.guard_fx_settlement() from public,anon,authenticated;
drop trigger if exists records_fx_settlement on public.records;
create trigger records_fx_settlement before insert or update or delete on public.records for each row execute function public.guard_fx_settlement();

-- ===================== اختيارية: خصوصية نقطة البيع =====================
-- Requires upgraded clients; raw financial records are no longer readable by
-- ordinary sales members. The projection preserves stock quantities, not costs.
alter table public.company_write_controls add column if not exists private_sales boolean not null default false;

create or replace function public.private_sales_name(c uuid) returns text
language sql security definer stable set search_path=pg_catalog,public as $privacy$
  select nullif(btrim(p.name),'')
  from public.pos_requests p
  where p.company_id=c and p.user_id=auth.uid() and p.approved
    and exists(select 1 from public.members m where m.company_id=c and m.user_id=p.user_id)
    and not exists(select 1 from public.pos_requests q join public.members m on m.company_id=q.company_id and m.user_id=q.user_id
      where q.company_id=c and q.approved and q.user_id<>p.user_id and btrim(q.name)=btrim(p.name))
    and not exists(select 1 from public.collectors x where x.company_id=c and x.user_id<>p.user_id and btrim(x.name)=btrim(p.name))
$privacy$;
revoke execute on function public.private_sales_name(uuid) from public,anon,authenticated;

create or replace function public.set_sales_privacy(p_company uuid,p_enabled boolean) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $privacy$
begin
  if not public.is_owner(p_company) or p_enabled is null then raise insufficient_privilege; end if;
  if p_enabled and exists(
    select 1 from public.members m join public.companies c on c.id=m.company_id
    where m.company_id=p_company and m.user_id<>c.owner
      and not exists(select 1 from public.collectors x where x.company_id=m.company_id and x.user_id=m.user_id)
      and not exists(select 1 from public.pos_requests p where p.company_id=m.company_id and p.user_id=m.user_id and p.approved and nullif(btrim(p.name),'') is not null
        and not exists(select 1 from public.pos_requests q join public.members z on z.company_id=q.company_id and z.user_id=q.user_id
          where q.company_id=m.company_id and q.approved and q.user_id<>m.user_id and btrim(q.name)=btrim(p.name))
        and not exists(select 1 from public.collectors x where x.company_id=m.company_id and x.user_id<>m.user_id and btrim(x.name)=btrim(p.name)))
  ) then raise exception 'sales privacy requires unique approved identities for all ordinary representatives'; end if;
  insert into public.company_write_controls(company_id,private_sales,changed_by)
    values(p_company,p_enabled,auth.uid())
  on conflict(company_id) do update set private_sales=excluded.private_sales,changed_by=excluded.changed_by,changed_at=clock_timestamp();
  return p_enabled;
end $privacy$;
revoke execute on function public.set_sales_privacy(uuid,boolean) from public,anon;
grant execute on function public.set_sales_privacy(uuid,boolean) to authenticated;

create or replace function public.sales_privacy_mode(p_company uuid) returns jsonb
language plpgsql security definer stable set search_path=pg_catalog,public as $privacy$
declare active boolean; name text; rev text;
begin
  if not (public.is_owner(p_company) or public.is_member(p_company)) then raise insufficient_privilege; end if;
  active:=not public.is_owner(p_company) and not exists(select 1 from public.collectors where company_id=p_company and user_id=auth.uid())
    and exists(select 1 from public.company_write_controls where company_id=p_company and private_sales);
  if not active then return jsonb_build_object('enabled',false); end if;
  name:=public.private_sales_name(p_company);
  if name is null then raise exception 'ambiguous or unapproved sales identity'; end if;
  select coalesce(max(updated_at)::text,'')||':'||count(*)::text into rev from public.records where company_id=p_company;
  return jsonb_build_object('enabled',true,'name',name,'revision',rev);
end $privacy$;
revoke execute on function public.sales_privacy_mode(uuid) from public,anon;
grant execute on function public.sales_privacy_mode(uuid) to authenticated;

-- Only the expressly approved representative may read their own writable records
-- directly. The restricted endpoint is the only route to catalog/stock rows.
create or replace function public.can_read(c uuid,k text,rid text,d jsonb) returns boolean
language plpgsql security definer stable set search_path=pg_catalog,public as $privacy$
declare me uuid:=auth.uid(); cn text; ca text[];
begin
  if exists(select 1 from public.companies where id=c and owner=me) then return true; end if;
  if not exists(select 1 from public.members where company_id=c and user_id=me) then return false; end if;
  select name,accounts into cn,ca from public.collectors where company_id=c and user_id=me;
  if not found then
    if not exists(select 1 from public.company_write_controls where company_id=c and private_sales) then return true; end if;
    cn:=public.private_sales_name(c);
    if cn is null then return false; end if;
    return k='seq' or (k in ('invoices','vouchers') and d->>'rep'=cn
      and not (d ?| array['costPosting','fxSettlement']));
  end if;
  if k in ('settings','seq') then return true; end if;
  if d is null then return k in ('accounts','invoices','vouchers','entries'); end if;
  if k='accounts' then return rid=any(ca) or d->>'group'='true' or d->>'repBox'=cn; end if;
  if k='invoices' then return d->>'party'=any(ca); end if;
  if k='vouchers' then return d->>'acc'=any(ca); end if;
  if k='entries' then return jsonb_typeof(d->'lines')='array' and exists(select 1 from jsonb_array_elements(d->'lines') l where l->>'acc'=any(ca)); end if;
  return false;
end $privacy$;

create or replace function public.pick_json(d jsonb,keys text[]) returns jsonb
language sql immutable set search_path=pg_catalog as $privacy$
  select coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) from jsonb_each(coalesce(d,'{}'::jsonb)) e where e.key=any(keys)
$privacy$;
revoke execute on function public.pick_json(jsonb,text[]) from public,anon,authenticated;

create or replace function public.sales_private_page(p_company uuid,p_after_kind text default '',p_after_id text default '',p_limit integer default 500)
returns table(kind text,id text,data jsonb,deleted boolean,updated_at timestamptz)
language plpgsql security definer stable set search_path=pg_catalog,public as $privacy$
declare me text; mode jsonb;
begin
  mode:=public.sales_privacy_mode(p_company);
  if mode->>'enabled' is distinct from 'true' then raise insufficient_privilege; end if;
  me:=mode->>'name';
  return query
  with recursive customers(aid) as (
    select 'customers'::text
    union
    select r.id from public.records r join customers c on r.data->>'parent'=c.aid
      where r.company_id=p_company and r.kind='accounts' and not r.deleted
  ), rows as (
    select r.kind,r.id,r.data,r.updated_at from public.records r
      where r.company_id=p_company and not r.deleted and r.data is not null
      and (r.kind,r.id)>(coalesce(p_after_kind,''),coalesce(p_after_id,''))
      and (
        r.kind in ('settings','seq','items','groups','invoices','transfers')
        or (r.kind='accounts' and (r.data->>'group'='true' or r.id in(select aid from customers)
          or (r.data->>'repBox'=me and (nullif(r.data->>'repBoxUserId','') is null or r.data->>'repBoxUserId'=auth.uid()::text)) or r.id='walkin'))
        or (r.kind='vouchers' and (r.data->>'rep'=me or exists(select 1 from public.records i
          where i.company_id=p_company and i.kind='invoices' and not i.deleted and i.data->>'rep'=me
          and i.id=coalesce(r.data->>'inv',r.data->'fxSettlement'->>'invoiceId'))))
      )
      order by r.kind,r.id limit greatest(1,least(coalesce(p_limit,500),500))
  )
  select r.kind,r.id,
    case r.kind
      when 'settings' then public.pick_json(r.data,array['company','address','phone','currency','currencyName','currency2','currency2Name','rate','showOld','oldFactor','startDate','paperWidth','receiptFooter','receiptHeader','receiptStamp','receiptCp','logo','waAuto','waMode','waAutoDirect','printFast','cars'])
      when 'seq' then r.data
      when 'items' then public.pick_json(r.data,array['id','code','name','barcode','barcodes','aliases','unit','group','variants','vcodes','sellPrice','consumerPrice','openQty','minQty','hidden','sellAt'])||jsonb_build_object('id',r.id)
      when 'groups' then public.pick_json(r.data,array['id','name','code','parent','hidden'])||jsonb_build_object('id',r.id)
      when 'accounts' then public.pick_json(r.data,array['id','code','name','type','parent','group','sys','phone','address','aliases','repBox','repBoxUserId','walkin','hidden'])||jsonb_build_object('id',r.id)
      when 'transfers' then public.pick_json(r.data,array['date','created','from','to','no'])||jsonb_build_object('id',r.id,'lines',coalesce((
        select jsonb_agg(public.pick_json(x,array['item','qty']) order by n) from jsonb_array_elements(r.data->'lines') with ordinality as l(x,n)
      ),'[]'::jsonb))
      when 'invoices' then
        case when r.data->>'rep'=me then public.pick_json(r.data,array['id','type','no','date','created','early','party','pay','cashAcc','cur','rate','discount','addition','addNote','note','rep','nl','previousNos','waReq','waSent','waSkip'])
          ||jsonb_build_object('id',r.id,'lines',coalesce((select jsonb_agg(public.pick_json(x,array['item','qty','price','cp','vn']) order by n)
            from jsonb_array_elements(r.data->'lines') with ordinality as l(x,n)),'[]'::jsonb))
        else public.pick_json(r.data,array['type','date','created','early','rep'])
          ||jsonb_build_object('id',r.id,'no',0,'party','','pay','cash','cashAcc','','cur','base','rate','','discount',0,'addition',0,'stockOnly',true,
            'lines',coalesce((select jsonb_agg(public.pick_json(x,array['item','qty'])||jsonb_build_object('price',0) order by n)
              from jsonb_array_elements(r.data->'lines') with ordinality as l(x,n)),'[]'::jsonb))
        end
      when 'vouchers' then public.pick_json(r.data,array['id','type','no','date','created','acc','cashAcc','amount','cur','rate','note','rep','inv','nl','previousNos','waReq','waSent','waSkip'])
        ||jsonb_build_object('id',r.id)
      else '{}'::jsonb
    end,false,r.updated_at
  from rows r order by r.kind,r.id;
end $privacy$;
revoke execute on function public.sales_private_page(uuid,text,text,integer) from public,anon;
grant execute on function public.sales_private_page(uuid,text,text,integer) to authenticated;

-- Source: aln007-security-hardening.sql
-- ALN-007 candidate, QA only until separately approved.
-- Requires alnoor_internal to remain outside PostgREST exposed schemas.
-- Apply after the existing Supabase schema; do not run on production without approval.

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


-- Source: aln008-rep-integrity.sql
-- ALN-008 candidate. Apply after aln007-security-hardening.sql.
-- Tested only in a rolled-back QA transaction. Not approved for deployment.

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


-- Source: aln013-shared-seq-guard.sql
-- ALN-013: protect the shared offline document-counter snapshot from non-owner changes.
-- QA candidate; apply only after approval. Does not repair already-corrupted counters.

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


-- Source: aln015-document-compare-save.sql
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


-- Source: aln015-document-batch.sql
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


-- Source: aln015-record-batch.sql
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


-- Source: db/r8_3_restore_fence.sql
-- R8.3 migration (identical to the last section of supabase.sql). Apply AFTER the 7.64 frontend is deployed.

-- ===================== R8.3: حاجز الاستعادة على الخادم + الاستعادة الطارئة =====================
-- كل كتابة على records من خلال الـ API لازم تحمل بروتوكول 2 ورقم «جيل الاستعادة» الحالي.
-- الأجهزة القديمة (بلا ترويسات) بترتفض وبتضل عملياتها محفوظة عندها لحتى تتحدّث.
-- كتابة SQL المباشرة (لوحة Supabase) ما فيها request.headers فما بتتأثر.
-- انتبه: طبّق هالقسم بعد نشر الواجهة الجديدة، لا قبلها.
create table if not exists public.restore_state (
  company_id uuid primary key references public.companies(id) on delete cascade,
  generation bigint not null default 0 check (generation >= 0)
);
create table if not exists public.restore_archive (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  generation bigint not null,
  actor uuid not null,
  reason text not null,
  records jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.restore_state enable row level security;
alter table public.restore_archive enable row level security;
revoke all on public.restore_state, public.restore_archive from public, anon, authenticated;
grant select on public.restore_archive to authenticated;
drop policy if exists restore_archive_owner on public.restore_archive;
create policy restore_archive_owner on public.restore_archive for select to authenticated using (public.is_owner(company_id));

create or replace function public.guard_restore_generation() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $fence$
declare h text := nullif(current_setting('request.headers', true), ''); c uuid; g bigint;
begin
  if h is null then return case when tg_op = 'DELETE' then old else new end; end if;
  c := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
  -- حذف الشركة نفسها (cascade) مش استعادة
  if tg_op = 'DELETE' and not exists (select 1 from public.companies where id = c) then return old; end if;
  if (h::jsonb ->> 'x-alnoor-protocol') is distinct from '2' then
    raise exception 'ALNOOR_UPDATE_REQUIRED: حدّث البرنامج قبل المزامنة — عملياتك محفوظة على الجهاز' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(c::text, 830083));
  select generation into g from public.restore_state where company_id = c;
  if (h::jsonb ->> 'x-alnoor-generation') is distinct from coalesce(g, 0)::text then
    raise exception 'ALNOOR_RESTORE_GENERATION: تمت استعادة بيانات الشركة — يلزم مزامنة جديدة قبل الرفع' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $fence$;
revoke execute on function public.guard_restore_generation() from public, anon, authenticated;
drop trigger if exists records_restore_fence on public.records;
create trigger records_restore_fence before insert or update or delete on public.records
  for each row execute function public.guard_restore_generation();

create or replace function public.restore_generation(p_company uuid) returns bigint
language plpgsql security definer stable set search_path = pg_catalog, public as $fence$
begin
  if auth.uid() is null or not (public.is_member(p_company) or public.is_owner(p_company)) then
    raise insufficient_privilege;
  end if;
  return coalesce((select generation from public.restore_state where company_id = p_company), 0);
end $fence$;
revoke execute on function public.restore_generation(uuid) from public, anon;
grant execute on function public.restore_generation(uuid) to authenticated;

create or replace function public.emergency_restore(
  p_company uuid, p_source_company uuid, p_expected_generation bigint,
  p_confirm_name text, p_reason text, p_records jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $fence$
declare g bigint; nm text; kinds constant text[] := array['accounts','items','groups','invoices','vouchers','entries','transfers','settings'];
begin
  if auth.uid() is null or not public.is_owner(p_company) or not public.company_active(p_company) then
    raise insufficient_privilege;
  end if;
  if p_source_company is distinct from p_company then raise exception 'ALNOOR_WRONG_COMPANY: النسخة تخص شركة أخرى'; end if;
  select name into nm from public.companies where id = p_company;
  if p_confirm_name is distinct from nm then raise exception 'ALNOOR_CONFIRM: اسم الشركة غير مطابق'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'ALNOOR_CONFIRM: اكتب سبب الاستعادة'; end if;
  if jsonb_typeof(p_records) is distinct from 'array' or jsonb_array_length(p_records) not between 1 and 50000 then
    raise exception 'ALNOOR_BACKUP: نسخة غير صالحة';
  end if;
  if exists (select 1 from jsonb_array_elements(p_records) x where not coalesce(
       x ->> 'kind' = any (kinds) and length(x ->> 'id') between 1 and 200 and jsonb_typeof(x -> 'data') = 'object', false))
     or not exists (select 1 from jsonb_array_elements(p_records) x where x ->> 'kind' = 'accounts')
     or (select count(*) from jsonb_array_elements(p_records))
        <> (select count(distinct (x ->> 'kind', x ->> 'id')) from jsonb_array_elements(p_records) x) then
    raise exception 'ALNOOR_BACKUP: نسخة غير صالحة';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company::text, 830083));
  select generation into g from public.restore_state where company_id = p_company;
  g := coalesce(g, 0);
  if p_expected_generation is distinct from g then
    raise exception 'ALNOOR_RESTORE_GENERATION: جرت استعادة أخرى — زامن وأعد المحاولة';
  end if;
  insert into public.restore_archive (company_id, generation, actor, reason, records)
  select p_company, g, auth.uid(), btrim(p_reason), coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    from public.records r where r.company_id = p_company;
  -- السندات قبل الفواتير عند الحذف (تبعيات)
  update public.records r set deleted = true, data = null, updated_by = auth.uid()
   where r.company_id = p_company and r.kind = any (kinds) and not r.deleted and r.kind <> 'settings'
     and not exists (select 1 from jsonb_array_elements(p_records) x where x ->> 'kind' = r.kind and x ->> 'id' = r.id);
  insert into public.records (company_id, kind, id, data, deleted, updated_by)
  select p_company, x.value ->> 'kind', x.value ->> 'id', x.value -> 'data', false, auth.uid()
    from jsonb_array_elements(p_records) with ordinality as x(value, n)
   order by array_position(kinds, x.value ->> 'kind'), (x.value -> 'data' ? 'returnOf'), x.n
  on conflict (company_id, kind, id) do update
    set data = excluded.data, deleted = false, updated_by = excluded.updated_by
    where public.records.deleted or public.records.data is distinct from excluded.data;
  insert into public.restore_state (company_id, generation) values (p_company, g + 1)
  on conflict (company_id) do update set generation = excluded.generation;
  return jsonb_build_object('generation', g + 1);
end $fence$;
revoke execute on function public.emergency_restore(uuid,uuid,bigint,text,text,jsonb) from public, anon;
grant execute on function public.emergency_restore(uuid,uuid,bigint,text,text,jsonb) to authenticated;


-- Source: db/r8_4_verified_restore.sql
-- R8.4: server-origin snapshots; apply only AFTER R8.3 in isolated QA.
-- Existing client-created backup files remain downloadable, but cannot restore a linked ledger.
-- This migration is deliberately not activated on hosted databases.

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


-- Tighten anonymous EXECUTE to match QA without broadening existing table grants.
revoke execute on function public.add_owner_member() from public, anon;
grant execute on function public.add_owner_member() to authenticated;
revoke execute on function public.admin_companies() from public, anon;
grant execute on function public.admin_companies() to authenticated;
revoke execute on function public.admin_set_until(uuid,timestamptz) from public, anon;
grant execute on function public.admin_set_until(uuid,timestamptz) to authenticated;
revoke execute on function public.companies_paid_guard() from public, anon;
grant execute on function public.companies_paid_guard() to authenticated;
revoke execute on function public.company_active(uuid) from public, anon;
grant execute on function public.company_active(uuid) to authenticated;
revoke execute on function public.is_app_admin() from public, anon;
grant execute on function public.is_app_admin() to authenticated;
revoke execute on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;
revoke execute on function public.is_owner(uuid) from public, anon;
grant execute on function public.is_owner(uuid) to authenticated;
revoke execute on function public.pending_pos(uuid) from public, anon;
grant execute on function public.pending_pos(uuid) to authenticated;
revoke execute on function public.pending_rejects(uuid) from public, anon;
grant execute on function public.pending_rejects(uuid) to authenticated;
commit;
