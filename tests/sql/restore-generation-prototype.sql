-- EXPERIMENT ONLY: disposable PostgreSQL, NOT a migration or production feature.
-- Requires the existing ALN-015 write gate. No destructive restore RPC is exposed.
\set ON_ERROR_STOP 1
begin;
do $$ begin
  if current_database() <> 'r8_restore_proto' then raise exception 'prototype database required'; end if;
end $$;
create table public.qa_restore_generation (
  company_id uuid primary key references public.companies(id) on delete cascade,
  generation bigint not null default 0 check(generation>=0)
);
alter table public.qa_restore_generation enable row level security;
insert into public.qa_restore_generation(company_id) select id from public.companies;
revoke all on public.qa_restore_generation from public,anon,authenticated;
grant select on public.qa_restore_generation to alnoor_document_writer;
create policy qa_generation_writer_read on public.qa_restore_generation for select to alnoor_document_writer
  using(public.is_member(company_id));
-- The existing non-login, non-bypass-RLS writer is the only API write role.
revoke insert,update,delete,truncate on public.records from public,anon,authenticated;
grant insert,update,delete on public.records to alnoor_document_writer;
revoke execute on function public.save_records_if_current(uuid,jsonb) from public,anon,authenticated;
revoke execute on function public.save_documents_if_current(uuid,jsonb) from public,anon,authenticated;
revoke execute on function public.save_document_if_current(uuid,text,text,jsonb,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.save_records_if_current(uuid,jsonb) to alnoor_document_writer;
grant execute on function public.save_documents_if_current(uuid,jsonb) to alnoor_document_writer;
grant execute on function public.save_document_if_current(uuid,text,text,jsonb,boolean,timestamptz) to alnoor_document_writer;
create function public.qa_get_restore_generation(p_company uuid) returns bigint
language plpgsql security definer set search_path='' as $$
declare g bigint;
begin
  if auth.uid() is null or not public.is_member(p_company) then raise insufficient_privilege; end if;
  select generation into g from public.qa_restore_generation where company_id=p_company;
  if not found then raise exception 'generation unavailable' using errcode='55000'; end if;
  return g;
end $$;
create function public.qa_save_at_generation(p_company uuid,p_generation bigint,p_records jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g bigint;
begin
  if auth.uid() is null or not public.is_member(p_company) or not public.company_active(p_company) then raise insufficient_privilege; end if;
  -- Future restore must acquire the identical transaction lock before baseline verification.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,820026));
  g:=public.qa_get_restore_generation(p_company);
  if p_generation is distinct from g then
    return jsonb_build_object('status','restore_generation_conflict','generation',g);
  end if;
  return public.save_records_if_current(p_company,p_records);
end $$;
grant create on schema public to alnoor_document_writer;
alter function public.qa_get_restore_generation(uuid) owner to alnoor_document_writer;
alter function public.qa_save_at_generation(uuid,bigint,jsonb) owner to alnoor_document_writer;
revoke create on schema public from alnoor_document_writer;
revoke all on function public.qa_get_restore_generation(uuid),public.qa_save_at_generation(uuid,bigint,jsonb) from public,anon;
grant execute on function public.qa_get_restore_generation(uuid),public.qa_save_at_generation(uuid,bigint,jsonb) to authenticated;
commit;
