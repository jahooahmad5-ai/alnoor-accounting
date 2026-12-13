-- =====================================================================
--  دفتر — إعداد قاعدة البيانات السحابية على Supabase
--  انسخ هذا الملف كاملاً، والصقه في: SQL Editor ← New query ← اضغط Run
--  (آمن إذا شغّلته أكثر من مرة)
-- =====================================================================

create extension if not exists pgcrypto;

-- الشركات (كل شركة لها بياناتها المستقلة)
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- المستخدمون المسموح لهم بالدخول لكل شركة
create table if not exists public.members (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  primary key (company_id, user_id)
);

-- كل السجلات (حسابات، مواد، فواتير، سندات، قيود، إعدادات)
create table if not exists public.records (
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid,
  primary key (company_id, kind, id)
);
create index if not exists records_sync_idx on public.records (company_id, updated_at);
-- Composite cursor and filtered reference lookup; no business rows rewritten.
create index if not exists records_sync_cursor_idx on public.records (company_id, updated_at, kind, id);
create index if not exists records_return_source_idx on public.records (company_id, (data->>'returnOf')) where kind='invoices' and not deleted and data ? 'returnOf';
create index if not exists records_fx_source_idx on public.records (company_id, (data->'fxSettlement'->>'invoiceId')) where kind='vouchers' and not deleted and data ? 'fxSettlement';
create index if not exists records_voucher_invoice_idx on public.records (company_id, (data->>'inv')) where kind='vouchers' and not deleted and data ? 'inv';

-- هل المستخدم الحالي عضو في الشركة؟
create or replace function public.is_member(c uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.members where company_id = c and user_id = auth.uid());
$$;

-- وقت التعديل يأتي من السيرفر دائماً (لا نعتمد على ساعة الموبايل)
create or replace function public.touch_record() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.touch_record();

-- منشئ الشركة يصبح عضواً فيها تلقائياً
create or replace function public.add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.members (company_id, user_id, role) values (new.id, new.owner, 'owner')
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists companies_owner on public.companies;
create trigger companies_owner after insert on public.companies
  for each row execute function public.add_owner_member();

-- إضافة مستخدم للشركة بإيميله (للمالك فقط)
create or replace function public.add_member(p_company uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare v_uid uuid;
begin
  if not exists (select 1 from public.companies where id = p_company and owner = auth.uid()) then
    raise exception 'فقط مالك الشركة يستطيع إضافة مستخدمين';
  end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email));
  if v_uid is null then return 'notfound'; end if;
  insert into public.members (company_id, user_id) values (p_company, v_uid) on conflict do nothing;
  return 'ok';
end $$;

-- ===================== الحماية (Row Level Security) =====================
alter table public.companies enable row level security;
alter table public.members   enable row level security;
alter table public.records   enable row level security;

drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select to authenticated
  using (owner = auth.uid() or public.is_member(id));
drop policy if exists companies_insert on public.companies;
create policy companies_insert on public.companies for insert to authenticated
  with check (owner = auth.uid());
drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update to authenticated
  using (owner = auth.uid());

drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated
  using (user_id = auth.uid() or public.is_member(company_id));
drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete to authenticated
  using (exists (select 1 from public.companies c where c.id = company_id and c.owner = auth.uid()));

-- هل المستخدم الحالي صاحب الشركة؟
create or replace function public.is_owner(c uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.companies where id = c and owner = auth.uid());
$$;

-- ===================== محصّل الديون (مندوب لزباين محدّدين بس) =====================
-- المدير بيعطي موبايل «محصّل» قائمة زباين: السيرفر ما بيبعتله إلا حساباتهن وفواتيرهن وسنداتهن وقيودهن
-- (ولا مواد ولا أسعار شراء ولا باقي الزباين)، وما بيقبل منه إلا سندات قبض لهالزباين على صندوقه
create table if not exists public.collectors (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  accounts text[] not null default '{}' check (cardinality(accounts) <= 500),
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
alter table public.collectors enable row level security;
create or replace function public.touch_collector() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists collectors_touch on public.collectors;
create trigger collectors_touch before update on public.collectors
  for each row execute function public.touch_collector();
drop policy if exists collectors_select on public.collectors;
create policy collectors_select on public.collectors for select to authenticated
  using (user_id = auth.uid() or public.is_owner(company_id));
drop policy if exists collectors_owner on public.collectors;
create policy collectors_owner on public.collectors for all to authenticated
  using (public.is_owner(company_id)) with check (public.is_owner(company_id));
grant select, insert, update, delete on public.collectors to authenticated;

-- شو بيقدر يقرا المستخدم الحالي من السجلات
create or replace function public.can_read(c uuid, k text, rid text, d jsonb) returns boolean
language plpgsql security definer stable set search_path = public as $$
declare me uuid := auth.uid(); cn text; ca text[];
begin
  if exists (select 1 from public.companies where id = c and owner = me) then return true; end if;
  if not exists (select 1 from public.members where company_id = c and user_id = me) then return false; end if;
  select name, accounts into cn, ca from public.collectors where company_id = c and user_id = me;
  if not found then return true; end if; -- مندوب عادي
  if k in ('settings', 'seq') then return true; end if;
  if d is null then return k in ('accounts', 'invoices', 'vouchers', 'entries'); end if; -- محذوف: بس الرقم (حتى ينمسح عنده)
  if k = 'accounts' then return rid = any(ca) or d->>'group' = 'true' or d->>'repBox' = cn; end if;
  if k = 'invoices' then return d->>'party' = any(ca); end if;
  if k = 'vouchers' then return d->>'acc' = any(ca); end if;
  if k = 'entries' then
    return jsonb_typeof(d->'lines') = 'array' and exists (select 1 from jsonb_array_elements(d->'lines') l where l->>'acc' = any(ca));
  end if;
  return false;
end $$;
-- رقم من jsonb (نص أو رقم) — فاضي أو غلط = null
create or replace function public.jnum(t text) returns numeric
language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  if t !~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?\s*$' then return null; end if;
  return t::numeric;
exception when others then return null;
end $$;
-- شو بيقبل السيرفر من موبايل المندوب/المحصّل (مش بس البرنامج): ولو حدا لعب بالموبايل
--   المندوب: فاتورة مبيع بأرقام صحيحة (كميات موجبة، أسعار مش سالبة، حسم بين صفر ومجموع الفاتورة)،
--            النقدي بصندوقه هو، وسند قبض بس على صندوقه
--   المحصّل: سند قبض بس، لزبون من زباينه، على صندوقه — ولا فواتير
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

-- السجلات: صاحب الشركة بيعمل كل شي. باقي الأعضاء (المندوبين) بيقروا،
-- وبيكتبوا فواتيرهم وسنداتهم بس (لازم يكون عليها اسم مندوب)، وما بيمسحوا ولا بيعدّلوا شي مش إلهن
drop policy if exists records_all on public.records;
drop policy if exists records_select on public.records;
create policy records_select on public.records for select to authenticated
  using (public.can_read(company_id, kind, id, data));
drop policy if exists records_owner on public.records;
create policy records_owner on public.records for all to authenticated
  using (public.is_owner(company_id)) with check (public.is_owner(company_id));
drop policy if exists records_rep_insert on public.records;
create policy records_rep_insert on public.records for insert to authenticated
  with check (public.is_member(company_id) and deleted = false and (
    kind = 'seq' or (kind in ('invoices', 'vouchers') and coalesce(data->>'rep', '') <> ''))
    and public.rep_can_write(company_id, kind, data));
drop policy if exists records_rep_update on public.records;
create policy records_rep_update on public.records for update to authenticated
  using (public.is_member(company_id) and (
    kind = 'seq' or (kind in ('invoices', 'vouchers') and updated_by = auth.uid() and deleted = false)))
  with check (public.is_member(company_id) and deleted = false and (
    kind = 'seq' or (kind in ('invoices', 'vouchers') and coalesce(data->>'rep', '') <> ''))
    and public.rep_can_write(company_id, kind, data));

grant usage on schema public to authenticated;
grant select, insert, update on public.companies to authenticated;
grant select, delete on public.members to authenticated;
grant select, insert, update, delete on public.records to authenticated;
revoke execute on function public.add_member(uuid, text) from public, anon;
grant execute on function public.add_member(uuid, text) to authenticated;
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.is_owner(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_owner(uuid) to authenticated;

-- ===================== تفعيل موبايلات نقطة البيع =====================
-- موبايل المندوب بيصوّر الباركود ← بيبعت طلب ← المدير بيكبس «تفعيل» من موبايله
create table if not exists public.pos_requests (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
alter table public.pos_requests enable row level security;
drop policy if exists pos_req_select on public.pos_requests;
create policy pos_req_select on public.pos_requests for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.companies c where c.id = company_id and c.owner = auth.uid()));
drop policy if exists pos_req_insert on public.pos_requests;
create policy pos_req_insert on public.pos_requests for insert to authenticated
  with check (user_id = auth.uid() and approved = false);
drop policy if exists pos_req_delete on public.pos_requests;
create policy pos_req_delete on public.pos_requests for delete to authenticated
  using ((user_id = auth.uid() and not approved) or exists (select 1 from public.companies c where c.id = company_id and c.owner = auth.uid()));
grant select, insert, delete on public.pos_requests to authenticated;

-- المدير بيفعّل موبايل نقطة بيع (بيصير عضو بالشركة)
create or replace function public.approve_pos(p_company uuid, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.companies where id = p_company and owner = auth.uid()) then
    raise exception 'فقط مالك الشركة يستطيع تفعيل نقطة بيع';
  end if;
  if not exists (select 1 from public.pos_requests where company_id = p_company and user_id = p_user) then return 'notfound'; end if;
  insert into public.members (company_id, user_id) values (p_company, p_user) on conflict do nothing;
  update public.pos_requests set approved = true where company_id = p_company and user_id = p_user;
  return 'ok';
end $$;

-- المدير بيوقّف موبايل نقطة بيع (بيطلع من الشركة)
create or replace function public.revoke_pos(p_company uuid, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.companies where id = p_company and owner = auth.uid()) then
    raise exception 'فقط مالك الشركة يستطيع إيقاف نقطة بيع';
  end if;
  if p_user = auth.uid() then return 'self'; end if;
  delete from public.members where company_id = p_company and user_id = p_user;
  delete from public.collectors where company_id = p_company and user_id = p_user;
  delete from public.pos_requests where company_id = p_company and user_id = p_user;
  return 'ok';
end $$;
-- المدير بيفعّل موبايل كـ«محصّل ديون» لزباين محدّدين (بنفس الخطوة: ما في لحظة بيشوف فيها كل شي)
create or replace function public.approve_collector(p_company uuid, p_user uuid, p_accounts text[]) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not exists (select 1 from public.companies where id = p_company and owner = auth.uid()) then
    raise exception 'فقط مالك الشركة يستطيع تفعيل محصّل';
  end if;
  select coalesce(nullif(trim(name), ''), 'محصّل') into v_name from public.pos_requests where company_id = p_company and user_id = p_user;
  if not found then return 'notfound'; end if;
  insert into public.collectors (company_id, user_id, name, accounts) values (p_company, p_user, left(v_name, 60), coalesce(p_accounts, '{}'))
  on conflict (company_id, user_id) do update set accounts = excluded.accounts;
  insert into public.members (company_id, user_id) values (p_company, p_user) on conflict do nothing;
  update public.pos_requests set approved = true where company_id = p_company and user_id = p_user;
  return 'ok';
end $$;
revoke execute on function public.approve_collector(uuid, uuid, text[]) from public, anon;
grant execute on function public.approve_collector(uuid, uuid, text[]) to authenticated;
revoke execute on function public.approve_pos(uuid, uuid) from public, anon;
revoke execute on function public.revoke_pos(uuid, uuid) from public, anon;
grant execute on function public.approve_pos(uuid, uuid) to authenticated;
grant execute on function public.revoke_pos(uuid, uuid) to authenticated;

-- ===================== ترقيم الفواتير والسندات من السيرفر (ما بيتكرر بين الأجهزة) =====================
create table if not exists public.counters (
  company_id uuid not null references public.companies(id) on delete cascade,
  key text not null,
  n bigint not null default 0,
  primary key (company_id, key)
);
alter table public.counters enable row level security;
-- الرقم الجاي لهالنوع (وما بيكون أصغر من أكبر رقم موجود عند الجهاز)
create or replace function public.take_no(p_company uuid, p_key text, p_min bigint default 0) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if not public.is_member(p_company) then raise exception 'not a member'; end if;
  insert into public.counters (company_id, key, n) values (p_company, p_key, greatest(coalesce(p_min, 0), 0) + 1)
  on conflict (company_id, key) do update set n = greatest(public.counters.n, coalesce(p_min, 0)) + 1
  returning n into v;
  return v;
end $$;
revoke execute on function public.take_no(uuid, text, bigint) from public, anon;
grant execute on function public.take_no(uuid, text, bigint) to authenticated;

-- ===================== النسخ الاحتياطية اليومية على السحابة =====================
-- موبايل صاحب الشركة بيرفع نسخة كاملة مضغوطة كل يوم (آخر 30 يوم) — بترجعلها من أي جهاز
-- صاحب الشركة بس بيشوفها وبيكتبها (المندوب لا)
create table if not exists public.backups (
  company_id uuid not null references public.companies(id) on delete cascade,
  day date not null,
  data text not null,
  size integer not null default 0,
  info jsonb,
  created_at timestamptz not null default now(),
  primary key (company_id, day)
);
alter table public.backups enable row level security;
drop policy if exists backups_owner on public.backups;
create policy backups_owner on public.backups for all to authenticated
  using (public.is_owner(company_id)) with check (public.is_owner(company_id));
grant select, insert, update, delete on public.backups to authenticated;

-- ===================== تعديلات المندوب يلي انرفضت =====================
-- المندوب عدّل فاتورته وهو بلا نت والمدير كان عدّلها قبله: السيرفر بيرفض تعديله (فوق)،
-- وموبايل المندوب بيحطه هون حتى يشوفه المدير ويقرّر. المندوب بيكتب بس (ما بيقرا)، والمدير بيقرا وبيمسح
create table if not exists public.rejected_edits (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('invoices', 'vouchers')),
  rec_id text not null check (length(rec_id) between 1 and 80),
  data jsonb check (data is null or octet_length(data::text) < 200000),
  rep text check (rep is null or length(rep) <= 60),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists rejected_edits_company_idx on public.rejected_edits (company_id, id);
alter table public.rejected_edits enable row level security;
-- حدّ: 200 تعديل مرفوض لكل شركة لسا ما انقرّروا (حتى ما حدا يعبّي الجدول)
create or replace function public.pending_rejects(c uuid) returns integer
language sql security definer stable set search_path = public as $$
  select case when public.is_member(c) or public.is_owner(c)
    then (select count(*)::integer from public.rejected_edits where company_id = c)
    else 0 end;
$$;
revoke execute on function public.pending_rejects(uuid) from public, anon;
grant execute on function public.pending_rejects(uuid) to authenticated;
drop policy if exists rejected_insert on public.rejected_edits;
create policy rejected_insert on public.rejected_edits for insert to authenticated
  with check (public.is_member(company_id) and created_by = auth.uid() and public.pending_rejects(company_id) < 200);
drop policy if exists rejected_select on public.rejected_edits;
create policy rejected_select on public.rejected_edits for select to authenticated
  using (public.is_owner(company_id));
drop policy if exists rejected_delete on public.rejected_edits;
create policy rejected_delete on public.rejected_edits for delete to authenticated
  using (public.is_owner(company_id));
grant select, insert, delete on public.rejected_edits to authenticated;

-- ===================== إبقاء المشروع صاحي =====================
-- شغلة يومية بـ GitHub (.github/workflows/keepalive.yml) بتنادي هالدالة حتى ما يوقّف Supabase المشروع (الخطة المجانية بعد 7 أيام بلا استعمال)
-- بترجّع 1 بس — ما بتشوف ولا بتغيّر أي بيانات
create or replace function public.ping() returns integer
language sql stable set search_path = public as $$ select 1 $$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- ===================== تنظيف الحسابات الوهمية =====================
-- حساب ما إله شركة، ولا هو عضو، ولا بعت طلب نقطة بيع = حساب وهمي/مهجور:
--   حسابات نقطة البيع التلقائية (pos-…@pos.daftar.app) بتنمسح بعد يوم، وغيرها بعد 7 أيام
create or replace function public.cleanup_orphan_users() returns integer
language plpgsql security definer set search_path = public, auth as $$
declare n integer;
begin
  delete from auth.users u
  where u.created_at < now() - (case when u.email like 'pos-%@pos.daftar.app' then interval '1 day' else interval '7 days' end)
    and not exists (select 1 from public.companies c where c.owner = u.id)
    and not exists (select 1 from public.members m where m.user_id = u.id)
    and not exists (select 1 from public.pos_requests r where r.user_id = u.id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.cleanup_orphan_users() from public, anon, authenticated;

-- حدّ لطلبات التفعيل يلي لسا ما انقبلت: 20 لكل شركة (حتى ما حدا يعبّي القائمة بطلبات وهمية)
create or replace function public.pending_pos(c uuid) returns integer
language sql security definer stable set search_path = public as $$
  select count(*)::integer from public.pos_requests where company_id = c and not approved;
$$;
revoke execute on function public.pending_pos(uuid) from public, anon;
grant execute on function public.pending_pos(uuid) to authenticated;
drop policy if exists pos_req_insert on public.pos_requests;
create policy pos_req_insert on public.pos_requests for insert to authenticated
  with check (user_id = auth.uid() and approved = false and public.pending_pos(company_id) < 20);

-- التنظيف كل يوم الساعة 3:17 الصبح (إذا pg_cron متوفر — موجود بـ Supabase)
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('daftar-cleanup-orphans', '17 3 * * *', 'select public.cleanup_orphan_users()');
  end if;
exception when others then
  raise notice 'ما قدرنا نفعّل التنظيف اليومي (pg_cron): % — فيك تشغّل select public.cleanup_orphan_users(); بإيدك', sqlerrm;
end $$;

-- تنظيف: الدالة القديمة انحلّ محلها rep_can_write
drop function if exists public.coll_can_write(uuid, text, jsonb);

-- ===================== الاشتراكات (تجربة شهر، وبعدها للقراءة بس) =====================
-- كل شركة إلها تاريخ انتهاء (paid_until). فاضي = بلا حد. شركة جديدة بتاخد تجربة شهر لحالها.
-- بعد الانتهاء السيرفر بيرفض أي حفظ (البيانات بتضل وبتنقرا — ما بينمسح شي أبداً).
-- صاحب البرنامج (app_admins) بس بيقدر يمدّد؛ صاحب الشركة ما بيقدر يغيّر تاريخه.
alter table public.companies add column if not exists paid_until timestamptz;

create table if not exists public.app_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;

create or replace function public.is_app_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$$;

create or replace function public.company_active(c uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select case when public.is_member(c) or public.is_owner(c)
    then coalesce((select paid_until is null or paid_until > now() from public.companies where id = c), false)
    else false end;
$$;
revoke execute on function public.company_active(uuid) from public, anon;
grant execute on function public.company_active(uuid) to authenticated;

-- التاريخ بيحطه السيرفر: شركة جديدة ← شهر تجربة (وإذا صاحبها أخد تجربة قبل ← ما في تجربة تانية)
-- auth.uid() فاضي = من لوحة Supabase نفسها (مسموح كل شي)
create or replace function public.companies_paid_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_app_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.paid_until := case when exists (select 1 from public.companies where owner = new.owner)
                           then now() else now() + interval '30 days' end;
  elsif new.paid_until is distinct from old.paid_until then
    new.paid_until := old.paid_until;
  end if;
  return new;
end $$;
drop trigger if exists companies_paid on public.companies;
create trigger companies_paid before insert or update on public.companies
  for each row execute function public.companies_paid_guard();

-- الحفظ بالسجلات بس إذا الاشتراك شغّال (فوق كل القواعد التانية: المدير والمندوب والمحصّل)
drop policy if exists records_active_ins on public.records;
create policy records_active_ins on public.records as restrictive for insert to authenticated
  with check (public.company_active(company_id));
drop policy if exists records_active_upd on public.records;
create policy records_active_upd on public.records as restrictive for update to authenticated
  using (public.company_active(company_id)) with check (public.company_active(company_id));
drop policy if exists records_active_del on public.records;
create policy records_active_del on public.records as restrictive for delete to authenticated
  using (public.company_active(company_id));

-- لوحة صاحب البرنامج: كل الشركات، ومين صاحبها، وآخر شغل، ولإيمتى
create or replace function public.admin_companies()
returns table (id uuid, name text, email text, created_at timestamptz, paid_until timestamptz, recs bigint, last_at timestamptz)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'denied'; end if;
  return query
    select c.id, c.name, u.email::text, c.created_at, c.paid_until,
           (select count(*) from public.records r where r.company_id = c.id),
           (select max(r.updated_at) from public.records r where r.company_id = c.id)
    from public.companies c left join auth.users u on u.id = c.owner
    order by c.created_at desc;
end $$;

create or replace function public.admin_set_until(p_company uuid, p_until timestamptz) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'denied'; end if;
  update public.companies set paid_until = p_until where id = p_company;
  return case when found then 'ok' else 'notfound' end;
end $$;
revoke execute on function public.admin_companies() from anon;
revoke execute on function public.admin_set_until(uuid, timestamptz) from anon;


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
