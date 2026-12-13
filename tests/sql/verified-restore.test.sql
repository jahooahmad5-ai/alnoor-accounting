\set ON_ERROR_STOP 1
-- Runs after restore-fence.test.sql on the disposable CI database only.
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000000a',false);
select set_config('request.headers','{"x-alnoor-protocol":"2","x-alnoor-generation":"2"}',false);
do $$
declare a uuid:='aaaaaaaa-0000-0000-0000-000000000001'; b uuid:='bbbbbbbb-0000-0000-0000-000000000002';
  sid bigint; r jsonb; again jsonb;
  req uuid:='aaaaaaaa-0000-0000-0000-000000000099';
begin
  if has_function_privilege(current_user,'public.emergency_restore(uuid,uuid,bigint,text,text,jsonb)','EXECUTE') then
    raise exception 'FAIL raw restore is still executable';
  end if;
  if has_table_privilege(current_user,'public.verified_restore_snapshots','INSERT') then
    raise exception 'FAIL client can fabricate verified snapshots';
  end if;
  begin
    perform public.capture_verified_restore_snapshot(a);
    raise exception 'FAIL incomplete ledger accepted';
  exception when others then if sqlerrm not like 'ALNOOR_BACKUP%' then raise; end if; end;
  insert into public.records(company_id,kind,id,data) values(a,'settings','main','{"company":"محل أ"}');
  sid:=public.capture_verified_restore_snapshot(a);
  if not exists(select 1 from public.list_verified_restore_snapshots(a) s where s.id=sid and s.record_count=5) then
    raise exception 'FAIL verified snapshot listing';
  end if;
  -- Remove one synthetic invoice via the versioned write path, then restore the verified ledger.
  r:=public.save_records_if_current(a,jsonb_build_array(jsonb_build_object('kind','invoices','id','i2','data',null,'deleted',true,
      'expected_updated_at',(select updated_at from public.records where company_id=a and kind='invoices' and id='i2'))));
  if r->>'status' is distinct from 'saved' then raise exception 'FAIL fixture delete: %',r; end if;
  if (select count(*) from public.records where company_id=a and kind='invoices' and not deleted)<>1 then raise exception 'FAIL fixture count'; end if;
  perform set_config('test.uid','00000000-0000-0000-0000-00000000000c',false);
  begin
    perform public.restore_verified_snapshot(b,sid,0,req,'محل ب','اختبار نسخة أجنبية');
    raise exception 'FAIL foreign snapshot accepted';
  exception when others then if sqlerrm not like 'ALNOOR_VERIFIED_SNAPSHOT_REQUIRED%' then raise; end if; end;
  perform set_config('test.uid','00000000-0000-0000-0000-00000000000b',false);
  begin
    perform public.capture_verified_restore_snapshot(a);
    raise exception 'FAIL rep snapshot capture';
  exception when insufficient_privilege then null; end;
  begin
    perform public.restore_verified_snapshot(a,sid,2,req,'محل أ','اختبار مندوب');
    raise exception 'FAIL rep restore';
  exception when insufficient_privilege then null; end;
  perform set_config('test.uid','00000000-0000-0000-0000-00000000000a',false);
  r:=public.restore_verified_snapshot(a,sid,2,req,'محل أ','اختبار استعادة موثوقة');
  if r->>'generation' is distinct from '3' then raise exception 'FAIL verified restore generation: %',r; end if;
  if (select count(*) from public.records where company_id=a and kind='invoices' and not deleted)<>2 then raise exception 'FAIL verified restore invoice count'; end if;
  again:=public.restore_verified_snapshot(a,sid,2,req,'محل أ','اختبار استعادة موثوقة');
  if again is distinct from r or public.restore_generation(a)<>3 then raise exception 'FAIL duplicate restore'; end if;
  begin
    perform public.restore_verified_snapshot(a,sid,3,req,'محل أ','اختبار تبديل الطلب');
    raise exception 'FAIL request mismatch';
  exception when others then if sqlerrm not like 'ALNOOR_REQUEST_MISMATCH%' then raise; end if; end;
  raise notice 'ok: R8.4 raw restore denied, immutable tenant snapshot restored, duplicate request harmless';
end $$;
reset role;
select set_config('request.headers','',false);
