-- R8.3 migration (identical to the last section of supabase.sql). Apply AFTER the 7.64 frontend is deployed.
begin;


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
commit;
