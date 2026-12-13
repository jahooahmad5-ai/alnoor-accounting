-- R8.3: حاجز الأجهزة القديمة والاستعادة الطارئة (بعد policies.test.sql، على نفس القاعدة)
\set ON_ERROR_STOP 1
insert into public.companies(id,name,owner,paid_until) values
 ('aaaaaaaa-0000-0000-0000-000000000001','محل أ','00000000-0000-0000-0000-00000000000a',null),
 ('bbbbbbbb-0000-0000-0000-000000000002','محل ب','00000000-0000-0000-0000-00000000000c',null);
insert into public.members(company_id,user_id) values
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a'),
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b'),
 ('bbbbbbbb-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000c')
 on conflict do nothing;
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000000a',false);
do $$
declare a uuid:='aaaaaaaa-0000-0000-0000-000000000001'; b uuid:='bbbbbbbb-0000-0000-0000-000000000002';
  inv jsonb:='{"id":"i1","type":"sale","pay":"cash","cashAcc":"cash","date":"2026-01-01","no":1,"lines":[{"item":"it","qty":2,"price":120}]}';
  base jsonb; r jsonb; msg text; n int;
begin
  perform set_config('request.headers','{"x-alnoor-protocol":"2","x-alnoor-generation":"0"}',false);
  insert into records(company_id,kind,id,data) values
    (a,'accounts','cash','{"id":"cash","name":"الصندوق"}'),(a,'items','it','{"id":"it","openQty":10,"openCost":100,"buyPrice":100,"sellPrice":120}');
  r:=save_records_if_current(a,jsonb_build_array(jsonb_build_object('kind','invoices','id','i1','data',inv,'deleted',false,'expected_updated_at',null)));
  if r->>'status'<>'saved' then raise exception 'FAIL new client save: %',r; end if;
  select jsonb_agg(jsonb_build_object('kind',kind,'id',id,'data',data)) into base from records where company_id=a and not deleted;
  raise notice 'ok: الجهاز المحدَّث يحفظ';

  -- جهاز قديم: بلا ترويسات البروتوكول
  perform set_config('request.headers','{"user-agent":"old"}',false);
  foreach msg in array array['update','upsert','rpc'] loop
    begin
      if msg='update' then update records set deleted=true,data=null where company_id=a and kind='items';
      elsif msg='upsert' then insert into records(company_id,kind,id,data) values(a,'items','old','{"id":"old"}');
      else perform save_records_if_current(a,jsonb_build_array(jsonb_build_object('kind','invoices','id','i1','data',null,'deleted',true,
             'expected_updated_at',(select updated_at from records where company_id=a and id='i1'))));
      end if;
      raise exception 'FAIL old client % accepted',msg;
    exception when others then
      if sqlerrm not like 'ALNOOR_UPDATE_REQUIRED%' then raise; end if;
    end;
  end loop;
  if (select count(*) from records where company_id=a and not deleted)<>3 then raise exception 'FAIL rows changed'; end if;
  raise notice 'ok: الجهاز القديم لا يعدّل ولا يضيف ولا يحذف';

  -- بيع ثانٍ ثم استعادة طارئة
  perform set_config('request.headers','{"x-alnoor-protocol":"2","x-alnoor-generation":"0"}',false);
  r:=save_records_if_current(a,jsonb_build_array(jsonb_build_object('kind','invoices','id','i2','data',inv||'{"id":"i2","no":2}','deleted',false,'expected_updated_at',null)));
  begin perform emergency_restore(a,b,0,'محل أ','سبب الاختبار',base); raise exception 'FAIL wrong source';
  exception when others then if sqlerrm not like 'ALNOOR_WRONG_COMPANY%' then raise; end if; end;
  begin perform emergency_restore(b,b,0,'محل ب','سبب الاختبار',base); raise exception 'FAIL A restored into B';
  exception when insufficient_privilege then null; end;
  begin perform emergency_restore(a,a,0,'خطأ','سبب الاختبار',base); raise exception 'FAIL name';
  exception when others then if sqlerrm not like 'ALNOOR_CONFIRM%' then raise; end if; end;
  begin perform emergency_restore(a,a,0,'محل أ','سبب الاختبار','[{"kind":"seq","id":"main","data":{}}]'); raise exception 'FAIL bad backup';
  exception when others then if sqlerrm not like 'ALNOOR_BACKUP%' then raise; end if; end;
  perform set_config('test.uid','00000000-0000-0000-0000-00000000000b',false);
  begin perform emergency_restore(a,a,0,'محل أ','سبب الاختبار',base); raise exception 'FAIL rep restored';
  exception when insufficient_privilege then null; end;
  perform set_config('test.uid','00000000-0000-0000-0000-00000000000c',false);
  begin perform emergency_restore(a,a,0,'محل أ','سبب الاختبار',base); raise exception 'FAIL B owner restored A';
  exception when insufficient_privilege then null; end;
  begin perform restore_generation(a); raise exception 'FAIL generation disclosed';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from restore_archive) then raise exception 'FAIL archive visible'; end if;
  raise notice 'ok: الاستعادة للمالك فقط ولا تعبر بين الشركتين بالاتجاهين';

  perform set_config('test.uid','00000000-0000-0000-0000-00000000000a',false);
  r:=emergency_restore(a,a,0,'محل أ','سبب الاختبار',base);
  if r->>'generation'<>'1' then raise exception 'FAIL generation %',r; end if;
  if (select count(*) from records where company_id=a and kind='invoices' and not deleted)<>1 then raise exception 'FAIL invoices after restore'; end if;
  select jsonb_array_length(records) into n from restore_archive where company_id=a;
  if n<>4 then raise exception 'FAIL archive rows %',n; end if;
  raise notice 'ok: الاستعادة أرجعت النسخة وأرشفت ما قبلها';

  begin
    perform save_records_if_current(a,jsonb_build_array(jsonb_build_object('kind','invoices','id','stale','data',inv||'{"id":"stale","no":3}','deleted',false,'expected_updated_at',null)));
    raise exception 'FAIL stale generation accepted';
  exception when others then if sqlerrm not like 'ALNOOR_RESTORE_GENERATION%' then raise; end if; end;
  begin perform emergency_restore(a,a,0,'محل أ','سبب الاختبار',base); raise exception 'FAIL replay';
  exception when others then if sqlerrm not like 'ALNOOR_RESTORE_GENERATION%' then raise; end if; end;
  perform set_config('request.headers','{"x-alnoor-protocol":"2","x-alnoor-generation":"1"}',false);
  -- إرجاع ما قبل الاستعادة (تراجع) يعيد الفاتورة المحذوفة
  select jsonb_agg(jsonb_build_object('kind',x->>'kind','id',x->>'id','data',x->'data')) into base
    from restore_archive, jsonb_array_elements(records) x where company_id=a and generation=0 and not (x->>'deleted')::boolean;
  r:=emergency_restore(a,a,1,'محل أ','تراجع عن الاستعادة',base);
  if (select count(*) from records where company_id=a and kind='invoices' and not deleted)<>2 then raise exception 'FAIL undo'; end if;
  raise notice 'ok: الجيل القديم مرفوض والتراجع يعيد الفاتورة';
end $$;
reset role;
select set_config('request.headers','',false);
