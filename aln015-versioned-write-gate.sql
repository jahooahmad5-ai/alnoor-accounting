-- ALN-015 final write gate. Install only with the compatible client.
-- Dedicated non-login, non-bypass-RLS execution role inherits authenticated policies.
create role alnoor_document_writer nologin inherit nobypassrls;
grant authenticated to alnoor_document_writer;
grant alnoor_document_writer to postgres;
grant usage,create on schema public to alnoor_document_writer;
alter function public.save_document_if_current(uuid,text,text,jsonb,boolean,timestamptz) owner to alnoor_document_writer;
alter function public.save_document_if_current(uuid,text,text,jsonb,boolean,timestamptz) security definer;
revoke create on schema public from alnoor_document_writer;
create or replace function alnoor_internal.require_versioned_document_write()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='DELETE' then
    -- Block direct authenticated deletion. Company cascade and privileged maintenance
    -- are not authenticated API document updates.
    if old.kind in ('invoices','vouchers') and current_user in ('authenticated','anon','alnoor_document_writer') then
      raise exception 'use versioned document deletion' using errcode='42501';
    end if;
    return old;
  end if;
  if new.kind in ('invoices','vouchers') and current_user in ('authenticated','anon') then
    raise exception 'use versioned document save; update the application' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function alnoor_internal.require_versioned_document_write() from public,anon,authenticated;
create trigger aln015_versioned_document_gate before insert or update or delete on public.records
for each row execute function alnoor_internal.require_versioned_document_write();
