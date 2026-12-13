\set ON_ERROR_STOP 1
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000000a',false);
do $$
declare c uuid:='11111111-1111-1111-1111-111111111111'; r jsonb; blocked boolean;
begin
  if public.qa_get_restore_generation(c)<>0 then raise exception 'initial generation';end if;
  r:=public.qa_save_at_generation(c,0,'[{"kind":"items","id":"item","deleted":false,"data":{"id":"item","openQty":10,"openCost":9,"buyPrice":9,"sellPrice":15}}]');
  if r->>'status' is distinct from 'saved' then raise exception 'current generation write failed: %',r;end if;
  blocked:=false;
  begin update records set data='{}' where company_id=c and kind='items'; exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'legacy direct item update allowed';end if;
  blocked:=false;
  begin perform public.save_records_if_current(c,'[]'); exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'legacy batch allowed';end if;
  blocked:=false;
  begin perform public.save_document_if_current(c,'invoices','legacy','{"id":"legacy"}',false,null); exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'legacy single document allowed';end if;
  blocked:=false;
  begin perform public.save_documents_if_current(c,'[]'); exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'legacy document batch allowed';end if;
  raise notice 'PASS: current generation write; direct and legacy RPC bypasses denied';
end $$;
reset role;
-- Simulate only the generation boundary, not a financial restore.
-- This privileged operation deliberately has no application API.
begin;
select pg_advisory_xact_lock(hashtextextended('11111111-1111-1111-1111-111111111111',820026));
update public.qa_restore_generation set generation=generation+1 where company_id='11111111-1111-1111-1111-111111111111';
commit;
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000000b',false);
do $$
declare c uuid:='11111111-1111-1111-1111-111111111111'; other uuid:='22222222-2222-2222-2222-222222222222';
  r jsonb; blocked boolean; payload jsonb:='[{"kind":"invoices","id":"offline_sale","deleted":false,"expected_updated_at":null,"data":{"id":"offline_sale","type":"sale","rep":"QA Rep","pay":"cash","cashAcc":"box","date":"2026-01-03","no":1,"lines":[{"item":"item","qty":1,"price":15}]}}]';
begin
  if public.qa_get_restore_generation(c)<>1 then raise exception 'generation boundary not visible';end if;
  r:=public.qa_save_at_generation(c,0,payload);
  if r->>'status' is distinct from 'restore_generation_conflict' then raise exception 'old offline invoice accepted: %',r;end if;
  r:=public.qa_save_at_generation(c,null,payload);
  if r->>'status' is distinct from 'restore_generation_conflict' then raise exception 'unknown generation accepted';end if;
  if exists(select 1 from records where company_id=c and id='offline_sale') then raise exception 'stale invoice written';end if;
  blocked:=false;
  begin perform public.qa_get_restore_generation(other); exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'foreign generation disclosed';end if;
  blocked:=false;
  begin perform public.qa_save_at_generation(other,0,payload); exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'foreign company write allowed';end if;
  blocked:=false;
  begin update public.qa_restore_generation set generation=1 where company_id=c; exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'representative can alter generation';end if;
  raise notice 'PASS: old and unknown generation denied; cross-tenant access and tampering denied';
  -- A different NEW document created in the new generation is accepted.
  payload:=jsonb_set(jsonb_set(payload,'{0,id}','"new_sale"'),'{0,data,id}','"new_sale"');
  r:=public.qa_save_at_generation(c,1,payload);
  if r->>'status' is distinct from 'saved' then raise exception 'new representative write failed: %',r;end if;
  r:=public.qa_save_at_generation(c,1,payload);
  if r->>'status' is distinct from 'saved' then raise exception 'same generation retry failed: %',r;end if;
  if (select count(*) from records where company_id=c and id='new_sale' and not deleted)<>1 then raise exception 'duplicate or missing new sale';end if;
  raise notice 'PASS: new generation representative write and exact retry';
end $$;
reset role;
do $$ begin
  if exists(select 1 from public.records where id='offline_sale') then raise exception 'stale row present';end if;
  if (select generation from public.qa_restore_generation where company_id='22222222-2222-2222-2222-222222222222')<>0 then raise exception 'other tenant generation changed';end if;
end $$;
