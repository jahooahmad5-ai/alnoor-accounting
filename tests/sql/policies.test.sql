-- فحص قواعد الحماية: المدير بيعمل كل شي، المندوب فواتيره وسنداته بس، والغريب ولا شي
\set ON_ERROR_STOP 1
create or replace function pg_temp.run(who text, q text) returns text language plpgsql as $f$
declare n int; r text;
begin
  perform set_config('test.uid', (case who when 'boss' then '00000000-0000-0000-0000-00000000000a' when 'rep' then '00000000-0000-0000-0000-00000000000b' else '00000000-0000-0000-0000-00000000000c' end), true);
  execute 'set local role authenticated';
  if q ~* '^\s*select' then execute q into r; reset role; return coalesce(r, 'null'); end if;
  execute q; get diagnostics n = row_count; reset role; return 'rows:' || n;
exception when others then reset role; return 'denied';
end $f$;
create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $f$
begin
  if got is distinct from want then raise exception 'FAIL: % — got %, want %', label, got, want; end if;
  raise notice 'ok: %', label;
end $f$;

select pg_temp.expect('owner creates company', pg_temp.run('boss', $$insert into companies(id,name) values ('11111111-1111-1111-1111-111111111111','ش')$$), 'rows:1');
insert into members(company_id,user_id) values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-00000000000b');
insert into pos_requests(company_id,user_id,name,approved) values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-00000000000b','محمد',true);
select pg_temp.expect('owner adds item', pg_temp.run('boss', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','items','it1','{"sellPrice":1000}')$$), 'rows:1');
select pg_temp.expect('owner adds invoice', pg_temp.run('boss', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','own1','{"no":1}')$$), 'rows:1');
select pg_temp.expect('owner adds rep box', pg_temp.run('boss', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','accounts','box_m','{"name":"صندوق المندوب: محمد","repBox":"محمد"}')$$), 'rows:1');

select pg_temp.expect('rep reads items', pg_temp.run('rep', $$select count(*)::text from records where kind='items'$$), '1');
select pg_temp.expect('rep writes own invoice', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','r1','{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}]}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'rows:1');
select pg_temp.expect('rep edits own invoice', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','r1','{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}],"x":1}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'rows:1');
select pg_temp.expect('rep writes receipt', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','v1','{"rep":"محمد","type":"receipt","amount":5,"acc":"c","cashAcc":"box_m"}')$$), 'rows:1');
select pg_temp.expect('rep updates seq', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','seq','main','{}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'rows:1');
select pg_temp.expect('rep invoice without rep name', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','r2','{}')$$), 'denied');
select pg_temp.expect('rep changes price (upsert)', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','items','it1','{"sellPrice":1}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'denied');
select pg_temp.expect('rep changes price (update)', pg_temp.run('rep', $$update records set data='{"sellPrice":1}' where kind='items'$$), 'rows:0');
select pg_temp.expect('rep edits boss invoice', pg_temp.run('rep', $$update records set data='{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}]}' where id='own1'$$), 'rows:0');
select pg_temp.expect('rep writes invoice r3', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','r3','{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}]}')$$), 'rows:1');
select pg_temp.expect('boss edits rep invoice', pg_temp.run('boss', $$update records set data='{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}],"boss":1}' where id='r3'$$), 'rows:1');
select pg_temp.expect('rep upsert on invoice boss edited is rejected (not silent)', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','r3','{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}],"x":2}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'denied');
select pg_temp.expect('rep soft-deletes', pg_temp.run('rep', $$update records set deleted=true where id='r1'$$), 'denied');
select pg_temp.expect('rep hard-deletes', pg_temp.run('rep', $$delete from records where id='r1'$$), 'rows:0');
select pg_temp.expect('rep adds new item', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','items','it9','{"sellPrice":1}')$$), 'denied');
select pg_temp.expect('rep adds account', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','accounts','a1','{}')$$), 'denied');
select pg_temp.expect('rep writes settings', pg_temp.run('rep', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','settings','main','{}')$$), 'denied');

select pg_temp.expect('stranger reads nothing', pg_temp.run('x', $$select count(*)::text from records$$), '0');
select pg_temp.expect('stranger writes', pg_temp.run('x', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','z','{"rep":"x"}')$$), 'denied');
select pg_temp.expect('stranger takes number', pg_temp.run('x', $$select take_no('11111111-1111-1111-1111-111111111111','sale',0)::text$$), 'denied');
select pg_temp.expect('stranger reads counters', pg_temp.run('x', $$select count(*)::text from counters$$), 'denied');

select pg_temp.expect('owner edits rep invoice', pg_temp.run('boss', $$update records set data='{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}],"fixed":1}' where id='r1'$$), 'rows:1');
select pg_temp.expect('rep blocked after owner edit', pg_temp.run('rep', $$update records set data='{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":10}]}' where id='r1'$$), 'rows:0');
select pg_temp.expect('owner deletes', pg_temp.run('boss', $$delete from records where id='v1'$$), 'rows:1');
select pg_temp.expect('price unchanged', (select data->>'sellPrice' from records where id='it1'), '1000');

select pg_temp.expect('number continues from device max', pg_temp.run('boss', $$select take_no('11111111-1111-1111-1111-111111111111','sale',40)::text$$), '41');
select pg_temp.expect('next number', pg_temp.run('boss', $$select take_no('11111111-1111-1111-1111-111111111111','sale',40)::text$$), '42');
select pg_temp.expect('stale device still unique', pg_temp.run('rep', $$select take_no('11111111-1111-1111-1111-111111111111','sale',30)::text$$), '43');

-- النسخ الاحتياطية على السحابة: صاحب الشركة بس
select pg_temp.expect('owner saves backup', pg_temp.run('boss', $$insert into backups(company_id,day,data) values ('11111111-1111-1111-1111-111111111111','2026-01-01','gz:x')$$), 'rows:1');
select pg_temp.expect('same day not overwritten', pg_temp.run('boss', $$insert into backups(company_id,day,data) values ('11111111-1111-1111-1111-111111111111','2026-01-01','gz:y') on conflict do nothing$$), 'rows:0');
select pg_temp.expect('owner reads backups', pg_temp.run('boss', $$select count(*)::text from backups$$), '1');
select pg_temp.expect('rep reads no backups', pg_temp.run('rep', $$select count(*)::text from backups$$), '0');
select pg_temp.expect('rep writes backup', pg_temp.run('rep', $$insert into backups(company_id,day,data) values ('11111111-1111-1111-1111-111111111111','2026-01-02','gz:z')$$), 'denied');
select pg_temp.expect('rep deletes backup', pg_temp.run('rep', $$delete from backups$$), 'rows:0');
select pg_temp.expect('stranger reads no backups', pg_temp.run('x', $$select count(*)::text from backups$$), '0');
select pg_temp.expect('owner deletes old backup', pg_temp.run('boss', $$delete from backups where day < '2026-02-01'$$), 'rows:1');

-- تنظيف الحسابات الوهمية
insert into auth.users (id, email, created_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'pos-old@pos.daftar.app', now() - interval '2 days'),   -- وهمي قديم ← ينمسح
  ('00000000-0000-0000-0000-0000000000d2', 'pos-new@pos.daftar.app', now() - interval '2 hours'),  -- جديد ← يضل
  ('00000000-0000-0000-0000-0000000000d3', 'someone@mail', now() - interval '3 days'),             -- عادي عمره 3 أيام ← يضل
  ('00000000-0000-0000-0000-0000000000d4', 'spam@mail', now() - interval '10 days'),               -- عادي قديم ← ينمسح
  ('00000000-0000-0000-0000-0000000000d5', 'pos-wait@pos.daftar.app', now() - interval '5 days');  -- بعت طلب ← يضل
insert into pos_requests (company_id, user_id, name) values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000d5', 'علي');
update auth.users set created_at = now() - interval '30 days' where email in ('boss@test', 'rep@test', 'stranger@test');
select pg_temp.expect('rep cannot run cleanup', pg_temp.run('rep', $$select cleanup_orphan_users()::text$$), 'denied');
select pg_temp.expect('cleanup removes orphans', public.cleanup_orphan_users()::text, '3');
select pg_temp.expect('kept users', (select string_agg(email, ',' order by email) from auth.users), 'boss@test,pos-new@pos.daftar.app,pos-wait@pos.daftar.app,rep@test,someone@mail');

-- حد طلبات التفعيل
do $$ begin
  for i in 1..19 loop
    insert into auth.users (id, email) values (('00000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid, 'pos-' || i || '@pos.daftar.app');
    perform set_config('test.uid', '00000000-0000-0000-0001-' || lpad(i::text, 12, '0'), true);
    set local role authenticated;
    insert into pos_requests (company_id, name) values ('11111111-1111-1111-1111-111111111111', 'x' || i);
    reset role;
  end loop;
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0001-000000000099', 'pos-99@pos.daftar.app');
create or replace function pg_temp.run_as(uid text, q text) returns text language plpgsql as $f$
begin perform set_config('test.uid', uid, true); execute 'set local role authenticated'; execute q; reset role; return 'ok';
exception when others then reset role; return 'denied'; end $f$;
select pg_temp.expect('21st pending request blocked', pg_temp.run_as('00000000-0000-0000-0001-000000000099', $$insert into pos_requests (company_id, name) values ('11111111-1111-1111-1111-111111111111', 'spam')$$), 'denied');

-- تعديلات المندوب المرفوضة: المندوب بيكتب بس، المدير بيقرا وبيمسح، والغريب ولا شي
select pg_temp.expect('rep sends rejected edit', pg_temp.run('rep', $$insert into rejected_edits(company_id,kind,rec_id,data,rep) values ('11111111-1111-1111-1111-111111111111','invoices','own1','{"no":1}','محمد')$$), 'rows:1');
select pg_temp.expect('rep sends rejected delete', pg_temp.run('rep', $$insert into rejected_edits(company_id,kind,rec_id,data,rep) values ('11111111-1111-1111-1111-111111111111','vouchers','v1',null,'محمد')$$), 'rows:1');
select pg_temp.expect('rep cannot read rejected edits', pg_temp.run('rep', $$select count(*)::text from rejected_edits$$), '0');
select pg_temp.expect('rep cannot delete rejected edits', pg_temp.run('rep', $$delete from rejected_edits$$), 'rows:0');
select pg_temp.expect('rep cannot fake sender', pg_temp.run('rep', $$insert into rejected_edits(company_id,kind,rec_id,created_by) values ('11111111-1111-1111-1111-111111111111','invoices','x','00000000-0000-0000-0000-00000000000a')$$), 'denied');
select pg_temp.expect('rejected edit: only invoices/vouchers', pg_temp.run('rep', $$insert into rejected_edits(company_id,kind,rec_id) values ('11111111-1111-1111-1111-111111111111','items','it1')$$), 'denied');
select pg_temp.expect('stranger cannot send rejected edit', pg_temp.run('x', $$insert into rejected_edits(company_id,kind,rec_id) values ('11111111-1111-1111-1111-111111111111','invoices','z')$$), 'denied');
select pg_temp.expect('owner reads rejected edits', pg_temp.run('boss', $$select count(*)::text from rejected_edits$$), '2');
select pg_temp.expect('stranger reads no rejected edits', pg_temp.run('x', $$select count(*)::text from rejected_edits$$), '0');
select pg_temp.expect('owner deletes rejected edit', pg_temp.run('boss', $$delete from rejected_edits where rec_id='own1'$$), 'rows:1');

-- ping: أي حدا (حتى بلا دخول) بيقدر يناديها، وبترجّع 1 بس
set role anon; select pg_temp.expect('anon can ping', (select public.ping())::text, '1'); reset role;

-- محصّل الديون: بيشوف زباينه بس (وفواتيرهن وسنداتهن وقيودهن)، وبيكتب سند قبض لإلهن على صندوقه بس
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'pos-salim@pos.daftar.app');
create or replace function pg_temp.coll(q text) returns text language plpgsql as $f$
declare n int; r text;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000e1', true);
  execute 'set local role authenticated';
  if q ~* '^\s*select' then execute q into r; reset role; return coalesce(r, 'null'); end if;
  execute q; get diagnostics n = row_count; reset role; return 'rows:' || n;
exception when others then reset role; return 'denied';
end $f$;
insert into records(company_id,kind,id,data) values
  ('11111111-1111-1111-1111-111111111111','accounts','customers','{"group":true,"name":"الزبائن"}'),
  ('11111111-1111-1111-1111-111111111111','accounts','cA','{"name":"زبون أ","parent":"customers"}'),
  ('11111111-1111-1111-1111-111111111111','accounts','cB','{"name":"زبون ب","parent":"customers"}'),
  ('11111111-1111-1111-1111-111111111111','accounts','box_s','{"name":"صندوق المندوب: سليم","repBox":"سليم"}'),
  ('11111111-1111-1111-1111-111111111111','accounts','cash','{"name":"الصندوق"}'),
  ('11111111-1111-1111-1111-111111111111','invoices','iA','{"party":"cA","lines":[]}'),
  ('11111111-1111-1111-1111-111111111111','invoices','iB','{"party":"cB","lines":[]}'),
  ('11111111-1111-1111-1111-111111111111','vouchers','vA','{"acc":"cA","type":"receipt"}'),
  ('11111111-1111-1111-1111-111111111111','vouchers','vB','{"acc":"cB","type":"receipt"}'),
  ('11111111-1111-1111-1111-111111111111','entries','eA','{"lines":[{"acc":"cA","dr":5},{"acc":"capital","cr":5}]}'),
  ('11111111-1111-1111-1111-111111111111','entries','eB','{"lines":[{"acc":"cB","dr":5},{"acc":"capital","cr":5}]}'),
  ('11111111-1111-1111-1111-111111111111','settings','main','{"company":"ش"}');
insert into pos_requests (company_id, user_id, name) values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000e1', 'سليم');
select pg_temp.expect('collector before approval reads nothing', pg_temp.coll($$select count(*)::text from records$$), '0');
select pg_temp.expect('rep cannot approve collector', pg_temp.run('rep', $$select approve_collector('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000e1','{cA,cB}')$$), 'denied');
select pg_temp.expect('owner approves collector', pg_temp.run('boss', $$select approve_collector('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000e1','{cA}')$$), 'ok');
select pg_temp.expect('collector sees his row', pg_temp.coll($$select name || ':' || array_to_string(accounts, ',') from collectors$$), 'سليم:cA');
select pg_temp.expect('collector accounts: his customer, groups, his box', pg_temp.coll($$select string_agg(id, ',' order by id) from records where kind='accounts'$$), 'box_s,cA,customers');
select pg_temp.expect('collector invoices: his customer only', pg_temp.coll($$select string_agg(id, ',' order by id) from records where kind='invoices'$$), 'iA');
select pg_temp.expect('collector vouchers: his customer only', pg_temp.coll($$select string_agg(id, ',' order by id) from records where kind='vouchers'$$), 'vA');
select pg_temp.expect('collector entries: his customer only', pg_temp.coll($$select string_agg(id, ',' order by id) from records where kind='entries'$$), 'eA');
select pg_temp.expect('collector reads no items', pg_temp.coll($$select count(*)::text from records where kind='items'$$), '0');
select pg_temp.expect('collector reads settings', pg_temp.coll($$select count(*)::text from records where kind='settings'$$), '1');
select pg_temp.expect('rep (not collector) still reads all', pg_temp.run('rep', $$select count(*)::text from records where kind='invoices' and id in ('iA','iB')$$), '2');
select pg_temp.expect('collector writes receipt', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','s1','{"type":"receipt","acc":"cA","cashAcc":"box_s","rep":"سليم","amount":10}')$$), 'rows:1');
select pg_temp.expect('collector edits own receipt', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','s1','{"type":"receipt","acc":"cA","cashAcc":"box_s","rep":"سليم","amount":12}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'rows:1');
select pg_temp.expect('collector receipt for other customer', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','s2','{"type":"receipt","acc":"cB","cashAcc":"box_s","rep":"سليم"}')$$), 'denied');
select pg_temp.expect('collector receipt into main cash', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','s3','{"type":"receipt","acc":"cA","cashAcc":"cash","rep":"سليم"}')$$), 'denied');
select pg_temp.expect('collector payment voucher', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','s4','{"type":"payment","acc":"cA","cashAcc":"box_s","rep":"سليم"}')$$), 'denied');
select pg_temp.expect('collector receipt under another name', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','vouchers','s5','{"type":"receipt","acc":"cA","cashAcc":"box_s","rep":"محمد"}')$$), 'denied');
select pg_temp.expect('collector writes invoice', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','s6','{"party":"cA","rep":"سليم"}')$$), 'denied');
select pg_temp.expect('collector updates seq', pg_temp.coll($$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','seq','main','{}') on conflict (company_id,kind,id) do update set data=excluded.data$$), 'rows:1');
select pg_temp.expect('collector cannot change his customers', pg_temp.coll($$update collectors set accounts='{cA,cB}'$$), 'rows:0');
select pg_temp.expect('owner gives collector another customer', pg_temp.run('boss', $$update collectors set accounts='{cA,cB}' where user_id='00000000-0000-0000-0000-0000000000e1'$$), 'rows:1');
select pg_temp.expect('collector now sees both', pg_temp.coll($$select string_agg(id, ',' order by id) from records where kind='invoices'$$), 'iA,iB');
select pg_temp.expect('deleted record visible as id only', pg_temp.run('boss', $$update records set data=null, deleted=true where id='cash'$$), 'rows:1');
select pg_temp.expect('collector sees deletion', pg_temp.coll($$select count(*)::text from records where id='cash' and deleted$$), '1');
select pg_temp.expect('owner stops collector', pg_temp.run('boss', $$select revoke_pos('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000e1')$$), 'ok');
select pg_temp.expect('stopped collector reads nothing', pg_temp.coll($$select count(*)::text from records$$), '0');
select pg_temp.expect('collector row removed', (select count(*)::text from collectors), '0');

-- المندوب العادي: السيرفر بيتأكد من الأرقام والصندوق (مش بس البرنامج)
create or replace function pg_temp.repw(id text, d text) returns text language sql as $f$
  select pg_temp.run('rep', format($q$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111',%L,%L,%L)$q$, split_part(id, ':', 1), split_part(id, ':', 2), d))
$f$;
select pg_temp.expect('rep: credit sale ok', pg_temp.repw('invoices:k1', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":2,"price":100}],"discount":50}'), 'rows:1');
select pg_temp.expect('rep: cash sale into own box ok', pg_temp.repw('invoices:k2', '{"rep":"محمد","type":"sale","pay":"cash","cashAcc":"box_m","lines":[{"qty":1,"price":100}]}'), 'rows:1');
select pg_temp.expect('rep: cash sale into main cash', pg_temp.repw('invoices:k3', '{"rep":"محمد","type":"sale","pay":"cash","cashAcc":"cash","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('rep: cash sale into another rep box', pg_temp.repw('invoices:k4', '{"rep":"محمد","type":"sale","pay":"cash","cashAcc":"box_s","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('rep: purchase invoice', pg_temp.repw('invoices:k5', '{"rep":"محمد","type":"purchase","pay":"credit","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('rep: sale return', pg_temp.repw('invoices:k6', '{"rep":"محمد","type":"saleReturn","pay":"credit","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('rep: negative qty', pg_temp.repw('invoices:k7', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":-5,"price":100}]}'), 'denied');
select pg_temp.expect('rep: negative price', pg_temp.repw('invoices:k8', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":-100}]}'), 'denied');
select pg_temp.expect('rep: discount bigger than invoice', pg_temp.repw('invoices:k9', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":100}],"discount":500}'), 'denied');
select pg_temp.expect('rep: negative discount', pg_temp.repw('invoices:k10', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":100}],"discount":-500}'), 'denied');
select pg_temp.expect('rep: lines not a list', pg_temp.repw('invoices:k11', '{"rep":"محمد","type":"sale","pay":"credit","lines":"x"}'), 'denied');
select pg_temp.expect('rep: receipt into own box ok', pg_temp.repw('vouchers:k12', '{"rep":"محمد","type":"receipt","amount":100,"acc":"c","cashAcc":"box_m"}'), 'rows:1');
select pg_temp.expect('rep: payment voucher', pg_temp.repw('vouchers:k13', '{"rep":"محمد","type":"payment","amount":100,"acc":"c","cashAcc":"box_m"}'), 'denied');
select pg_temp.expect('rep: receipt into main cash', pg_temp.repw('vouchers:k14', '{"rep":"محمد","type":"receipt","amount":100,"acc":"c","cashAcc":"cash"}'), 'denied');
select pg_temp.expect('rep: receipt with zero amount', pg_temp.repw('vouchers:k15', '{"rep":"محمد","type":"receipt","amount":0,"acc":"c","cashAcc":"box_m"}'), 'denied');
select pg_temp.expect('rep: receipt into another rep box', pg_temp.repw('vouchers:k16', '{"rep":"محمد","type":"receipt","amount":100,"acc":"c","cashAcc":"box_s"}'), 'denied');
-- Regression: impersonation, invalid financial values and approved identity immutability.
select pg_temp.expect('rep cannot use another approved name', pg_temp.repw('invoices:hard1', '{"rep":"سليم","type":"sale","pay":"credit","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('rep cannot delete approved identity', pg_temp.run('rep', $$delete from pos_requests where approved and user_id=auth.uid()$$), 'rows:0');
select pg_temp.expect('empty invoice rejected', pg_temp.repw('invoices:hard2', '{"rep":"محمد","type":"sale","pay":"credit","lines":[]}'), 'denied');
select pg_temp.expect('malformed price rejected', pg_temp.repw('invoices:hard3', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":"oops"}]}'), 'denied');
select pg_temp.expect('nonfinite quantity rejected', pg_temp.repw('invoices:hard4', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":"NaN","price":100}]}'), 'denied');
select pg_temp.expect('invalid FX rejected', pg_temp.repw('invoices:hard5', '{"rep":"محمد","type":"sale","pay":"credit","cur":"fx","rate":0,"lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('invalid discount rejected', pg_temp.repw('invoices:hard6', '{"rep":"محمد","type":"sale","pay":"credit","discount":"oops","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('owner still writes anything', pg_temp.run('boss', $$insert into records(company_id,kind,id,data) values ('11111111-1111-1111-1111-111111111111','invoices','k17','{"type":"purchase","pay":"cash","cashAcc":"cash","lines":[]}')$$), 'rows:1');

-- الاشتراكات: تجربة شهر، وبعدها للقراءة بس (ما بينمسح شي)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000c', 'stranger@test') on conflict do nothing;
create or replace function pg_temp.c1(q text) returns text language sql as $f$ select replace(q, 'C1', '11111111-1111-1111-1111-111111111111') $f$;
select pg_temp.expect('new company gets 30 days', (select (paid_until between now() + interval '29 days' and now() + interval '31 days')::text from companies where id = '11111111-1111-1111-1111-111111111111'), 'true');
select pg_temp.expect('owner cannot extend himself', pg_temp.run('boss', pg_temp.c1($$update companies set paid_until = '2099-01-01' where id = 'C1'$$)), 'rows:1');
select pg_temp.expect('date unchanged', (select (paid_until < '2099-01-01')::text from companies where id = '11111111-1111-1111-1111-111111111111'), 'true');
select pg_temp.expect('owner can still rename', pg_temp.run('boss', pg_temp.c1($$update companies set name = 'محل' where id = 'C1'$$)), 'rows:1');
select pg_temp.expect('second company: no second trial', pg_temp.run('boss', $$insert into companies(id,name,paid_until) values ('22222222-2222-2222-2222-222222222222','تانية','2099-01-01')$$), 'rows:1');
select pg_temp.expect('second company already ended', (select (paid_until <= now())::text from companies where id = '22222222-2222-2222-2222-222222222222'), 'true');
select pg_temp.expect('stranger new company gets trial', pg_temp.run('x', $$insert into companies(id,name) values ('33333333-3333-3333-3333-333333333333','غريب')$$), 'rows:1');
select pg_temp.expect('stranger trial is 30 days', (select (paid_until > now() + interval '29 days')::text from companies where id = '33333333-3333-3333-3333-333333333333'), 'true');
-- الشهر خلص
update companies set paid_until = now() - interval '1 day' where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.expect('expired: owner reads', pg_temp.run('boss', $$select (count(*) > 0)::text from records$$), 'true');
select pg_temp.expect('expired: owner cannot add', pg_temp.run('boss', pg_temp.c1($$insert into records(company_id,kind,id,data) values ('C1','items','exp1','{}')$$)), 'denied');
select pg_temp.expect('expired: owner cannot edit', pg_temp.run('boss', $$update records set data='{"sellPrice":5}' where id='it1'$$), 'rows:0');
select pg_temp.expect('expired: owner cannot delete', pg_temp.run('boss', $$delete from records where id='it1'$$), 'rows:0');
select pg_temp.expect('expired: rep cannot sell', pg_temp.repw('invoices:exp2', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":100}]}'), 'denied');
select pg_temp.expect('expired: rep reads', pg_temp.run('rep', $$select (count(*) > 0)::text from records where kind='items'$$), 'true');
select pg_temp.expect('expired: data still there', (select data->>'sellPrice' from records where id='it1'), '1000');
-- لوحة صاحب البرنامج
select pg_temp.expect('non-admin cannot list', pg_temp.run('boss', $$select count(*)::text from admin_companies()$$), 'denied');
select pg_temp.expect('non-admin cannot extend', pg_temp.run('boss', pg_temp.c1($$select admin_set_until('C1', '2099-01-01')$$)), 'denied');
select pg_temp.expect('nobody reads admins', pg_temp.run('boss', $$select count(*)::text from app_admins$$), 'denied');
insert into app_admins values ('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect('admin lists companies', pg_temp.run('x', $$select count(*)::text from admin_companies()$$), '3');
select pg_temp.expect('admin sees owner email', pg_temp.run('x', pg_temp.c1($$select email from admin_companies() where id = 'C1'$$)), 'boss@test');
select pg_temp.expect('admin extends a year', pg_temp.run('x', pg_temp.c1($$select admin_set_until('C1', now() + interval '1 year')$$)), 'ok');
select pg_temp.expect('renewed: owner writes again', pg_temp.run('boss', pg_temp.c1($$insert into records(company_id,kind,id,data) values ('C1','items','exp3','{}')$$)), 'rows:1');
select pg_temp.expect('admin sets unlimited', pg_temp.run('x', pg_temp.c1($$select admin_set_until('C1', null)$$)), 'ok');
select pg_temp.expect('unlimited: rep sells', pg_temp.repw('invoices:exp4', '{"rep":"محمد","type":"sale","pay":"credit","lines":[{"qty":1,"price":100}]}'), 'rows:1');


-- New controls are additive: no company has a closed period by default.
select pg_temp.expect('no automatic period closing', (select count(*)::text from company_periods), '0');
select pg_temp.expect('owner inserts historical document before explicit close', pg_temp.run('boss', pg_temp.c1($$insert into records(company_id,kind,id,data) values ('C1','invoices','audit_doc','{"date":"2026-01-15","amount":100}')$$)), 'rows:1');
select pg_temp.expect('owner edits audited document', pg_temp.run('boss', pg_temp.c1($$update records set data='{"date":"2026-01-15","amount":120}' where company_id='C1' and id='audit_doc'$$)), 'rows:1');
select pg_temp.expect('audit captures old and new values', pg_temp.run('boss', $$select (old_data->>'amount') || ':' || (new_data->>'amount') from record_audit where record_id='audit_doc' and operation='update'$$), '100:120');
select pg_temp.expect('audit identifies acting user', pg_temp.run('boss', $$select actor::text from record_audit where record_id='audit_doc' and operation='update'$$), '00000000-0000-0000-0000-00000000000a');
select pg_temp.expect('rep cannot see audit', pg_temp.run('rep', $$select count(*)::text from record_audit$$), '0');
select pg_temp.expect('stranger cannot see company audit', pg_temp.run('x', $$select count(*)::text from record_audit where record_id='audit_doc'$$), '0');
select pg_temp.expect('owner cannot erase audit', pg_temp.run('boss', $$delete from record_audit where record_id='audit_doc'$$), 'denied');
select pg_temp.expect('representative cannot close period', pg_temp.run('rep', pg_temp.c1($$select close_accounting_period('C1','2026-01-31')::text$$)), 'denied');
select pg_temp.expect('owner can explicitly close period', pg_temp.run('boss', pg_temp.c1($$select close_accounting_period('C1','2026-01-31')::text$$)), '2026-01-31');
select pg_temp.expect('closed invoice cannot be altered', pg_temp.run('boss', pg_temp.c1($$update records set data='{"date":"2026-01-15","amount":999}' where company_id='C1' and id='audit_doc'$$)), 'denied');
select pg_temp.expect('closed invoice cannot be deleted', pg_temp.run('boss', pg_temp.c1($$delete from records where company_id='C1' and id='audit_doc'$$)), 'denied');
select pg_temp.expect('closed invoice is unchanged', (select data->>'amount' from records where id='audit_doc'), '120');
select pg_temp.expect('identical closed invoice can resync', pg_temp.run('boss', pg_temp.c1($$insert into records(company_id,kind,id,data) values ('C1','invoices','audit_doc','{"date":"2026-01-15","amount":120}') on conflict(company_id,kind,id) do update set data=excluded.data$$)), 'rows:1');
select pg_temp.expect('identical resync adds no audit change', (select count(*)::text from record_audit where record_id='audit_doc'), '2');
select pg_temp.expect('new invoice in closed period denied', pg_temp.run('boss', pg_temp.c1($$insert into records(company_id,kind,id,data) values ('C1','invoices','audit_old','{"date":"2026-01-31"}')$$)), 'denied');
select pg_temp.expect('new invoice in open period allowed', pg_temp.run('boss', pg_temp.c1($$insert into records(company_id,kind,id,data) values ('C1','invoices','audit_new','{"date":"2026-02-01"}')$$)), 'rows:1');
select pg_temp.expect('cannot move open invoice into closed period', pg_temp.run('boss', pg_temp.c1($$update records set data='{"date":"2026-01-31"}' where company_id='C1' and id='audit_new'$$)), 'denied');
select pg_temp.expect('cannot reopen period through close RPC', pg_temp.run('boss', pg_temp.c1($$select close_accounting_period('C1','2026-01-01')::text$$)), 'denied');



-- Optional server price review must not activate automatically or change old prices.
select pg_temp.expect('price review disabled by default', (select count(*)::text from company_write_controls), '0');
select pg_temp.expect('rep cannot configure price review', pg_temp.run('rep', pg_temp.c1($$select set_price_review('C1',true)::text$$)), 'denied');
select pg_temp.expect('owner enables price review explicitly', pg_temp.run('boss', pg_temp.c1($$select set_price_review('C1',true)::text$$)), 'true');
select pg_temp.expect('rep price within catalog range', pg_temp.repw('invoices:price_good','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","lines":[{"item":"it1","qty":1,"price":950}]}'), 'rows:1');
select pg_temp.expect('rep price too high enters review', pg_temp.repw('invoices:price_high','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","lines":[{"item":"it1","qty":1,"price":1200}]}'), 'denied');
select pg_temp.expect('rep low effective price after discount enters review', pg_temp.repw('invoices:price_low','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","discount":200,"lines":[{"item":"it1","qty":1,"price":1000}]}'), 'denied');
select pg_temp.expect('rep price correctly converted from FX', pg_temp.repw('invoices:price_fx','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","cur":"fx","rate":10,"lines":[{"item":"it1","qty":1,"price":100}]}'), 'rows:1');
select pg_temp.expect('owner approves exceptional offline price unchanged', pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','price_approved','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","lines":[{"item":"it1","qty":1,"price":1200}]}')$$)), 'rows:1');
select pg_temp.expect('owner disables price review', pg_temp.run('boss', pg_temp.c1($$select set_price_review('C1',false)::text$$)), 'false');

-- Posted costs are additive; the source sale and return are immutable.
select pg_temp.expect('owner creates frozen sale',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','frozen_sale','{"type":"sale","date":"2026-03-01","party":"customer","lines":[{"item":"it1","qty":2,"price":1000}],"costPosting":{"version":1,"key":"test","costs":[500]}}')$$)), 'rows:1');
select pg_temp.expect('rep cannot inject a cost posting',pg_temp.repw('invoices:forged_cost','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","lines":[{"item":"it1","qty":1,"price":1000}],"costPosting":{"version":1,"key":"test","costs":[0]}}'), 'denied');
select pg_temp.expect('owner cannot modify posted costs',pg_temp.run('boss', $$update records set data=jsonb_set(data,'{costPosting,costs,0}','1') where id='frozen_sale'$$),'denied');
select pg_temp.expect('owner may correct metadata of posted sale',pg_temp.run('boss', $$update records set data=data||'{"note":"memo"}' where id='frozen_sale'$$),'rows:1');
select pg_temp.expect('owner links valid return',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','frozen_return','{"type":"saleReturn","date":"2026-03-02","party":"customer","returnOf":"frozen_sale","lines":[{"item":"it1","qty":1,"price":1000}],"costPosting":{"version":1,"key":"test","costs":[250]}}')$$)),'rows:1');
select pg_temp.expect('excess linked return blocked',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','frozen_over','{"type":"saleReturn","date":"2026-03-02","party":"customer","returnOf":"frozen_sale","lines":[{"item":"it1","qty":2,"price":1000}],"costPosting":{"version":1,"key":"test","costs":[500]}}')$$)),'denied');
select pg_temp.expect('owner cannot delete source sale',pg_temp.run('boss',$$delete from records where id='frozen_sale'$$),'denied');
select pg_temp.expect('record key cannot be changed',pg_temp.run('boss',$$update records set id='changed_key' where id='frozen_sale'$$),'denied');

-- Linked purchase returns retain the source invoice and reject excess or wrong-type links.
select pg_temp.expect('owner creates source purchase',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','pr_source','{"type":"purchase","date":"2026-03-01","party":"supplier","lines":[{"item":"it1","qty":10,"price":300}]}')$$)),'rows:1');
select pg_temp.expect('owner links purchase return',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','pr_return','{"type":"purchaseReturn","date":"2026-03-02","party":"supplier","returnOf":"pr_source","lines":[{"item":"it1","qty":4,"price":300}],"costPosting":{"version":1,"key":"test","costs":[800]}}')$$)),'rows:1');
select pg_temp.expect('purchase return exceeding source blocked',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','pr_over','{"type":"purchaseReturn","date":"2026-03-02","party":"supplier","returnOf":"pr_source","lines":[{"item":"it1","qty":7,"price":300}],"costPosting":{"version":1,"key":"test","costs":[1400]}}')$$)),'denied');
select pg_temp.expect('purchase return wrong source type blocked',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','pr_wrong','{"type":"purchaseReturn","date":"2026-03-02","party":"customer","returnOf":"frozen_sale","lines":[{"item":"it1","qty":1,"price":1000}],"costPosting":{"version":1,"key":"test","costs":[250]}}')$$)),'denied');
select pg_temp.expect('cannot alter linked purchase source',pg_temp.run('boss',$$update records set data=jsonb_set(data,'{lines,0,qty}','20') where id='pr_source'$$),'denied');

-- Realized FX: allocate the original carrying amount, independently of cash exchanged.
select pg_temp.expect('owner creates FX gain and loss accounts',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','accounts','fxGain','{"type":"revenue"}'),('C1','accounts','fxLoss','{"type":"expense"}')$$)),'rows:2');
select pg_temp.expect('owner creates foreign invoice',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','fx_invoice','{"type":"sale","date":"2026-03-01","pay":"credit","party":"customer","cur":"fx","rate":10,"lines":[{"qty":1,"price":100}]}')$$)),'rows:1');
select pg_temp.expect('owner settles FX at original carrying rate',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','vouchers','fx_receipt','{"type":"receipt","date":"2026-03-02","acc":"customer","cashAcc":"box_m","cur":"fx","rate":12,"amount":40,"fxSettlement":{"version":1,"invoiceId":"fx_invoice","amount":40,"rate":12,"sourceRate":10,"appliedBase":400,"acc":"customer","cashAcc":"box_m","type":"receipt","date":"2026-03-02"}}')$$)),'rows:1');
select pg_temp.expect('false FX carrying amount blocked',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','vouchers','fx_bad','{"type":"receipt","date":"2026-03-02","acc":"customer","cashAcc":"box_m","cur":"fx","rate":12,"amount":60,"fxSettlement":{"version":1,"invoiceId":"fx_invoice","amount":60,"rate":12,"sourceRate":10,"appliedBase":720,"acc":"customer","cashAcc":"box_m","type":"receipt","date":"2026-03-02"}}')$$)),'denied');
select pg_temp.expect('owner closes remaining FX amount',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','vouchers','fx_receipt2','{"type":"receipt","date":"2026-03-02","acc":"customer","cashAcc":"box_m","cur":"fx","rate":12,"amount":60,"fxSettlement":{"version":1,"invoiceId":"fx_invoice","amount":60,"rate":12,"sourceRate":10,"appliedBase":600,"acc":"customer","cashAcc":"box_m","type":"receipt","date":"2026-03-02"}}')$$)),'rows:1');
select pg_temp.expect('owner cannot edit settled source rate',pg_temp.run('boss',$$update records set data=jsonb_set(data,'{rate}','15') where id='fx_invoice'$$),'denied');
select pg_temp.expect('owner cannot delete settled voucher',pg_temp.run('boss',$$delete from records where id='fx_receipt'$$),'denied');



-- Sales privacy is opt-in. The owner retains full rows; the representative obtains only
-- their own records and stock quantities, not purchasing costs or other customers' invoices.
select pg_temp.expect('owner creates private catalog fixture',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','items','privacy_item','{"id":"privacy_item","name":"item","sellPrice":100,"buyPrice":50,"openQty":20,"openCost":40}')$$)),'rows:1');
select pg_temp.expect('owner creates private purchase fixture',pg_temp.run('boss',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','invoices','privacy_purchase','{"id":"privacy_purchase","type":"purchase","no":1,"date":"2026-03-01","party":"supplier_secret","pay":"credit","cur":"base","lines":[{"item":"privacy_item","qty":10,"price":50}],"note":"secret"}')$$)),'rows:1');
select pg_temp.expect('rep legacy catalog still readable before opt-in',pg_temp.run('rep',$$select data->>'buyPrice' from records where id='privacy_item'$$),'50');
select pg_temp.expect('rep cannot configure privacy',pg_temp.run('rep',pg_temp.c1($$select set_sales_privacy('C1',true)::text$$)),'denied');
select pg_temp.expect('owner explicitly enables privacy',pg_temp.run('boss',pg_temp.c1($$select set_sales_privacy('C1',true)::text$$)),'true');
select pg_temp.expect('rep mode activated',pg_temp.run('rep',pg_temp.c1($$select sales_privacy_mode('C1')->>'enabled'$$)),'true');
select pg_temp.expect('rep direct catalog access denied',pg_temp.run('rep',$$select count(*)::text from records where id='privacy_item'$$),'0');
select pg_temp.expect('rep direct purchase access denied',pg_temp.run('rep',$$select count(*)::text from records where id='privacy_purchase'$$),'0');
select pg_temp.expect('rep direct journal access denied',pg_temp.run('rep',$$select count(*)::text from records where kind='entries'$$),'0');
select pg_temp.expect('rep projection excludes costs',pg_temp.run('rep',pg_temp.c1($$select (not (data ?| array['buyPrice','openCost']))::text from sales_private_page('C1','','',500) where id='privacy_item'$$)),'true');
select pg_temp.expect('rep projection preserves stock qty',pg_temp.run('rep',pg_temp.c1($$select data->>'openQty' from sales_private_page('C1','','',500) where id='privacy_item'$$)),'20');
select pg_temp.expect('rep projection masks purchase price and party',pg_temp.run('rep',pg_temp.c1($$select (data->'lines'->0->>'price')||':'||(data->>'party')||':'||(data->'lines'->0->>'qty') from sales_private_page('C1','','',500) where id='privacy_purchase'$$)),'0::10');
select pg_temp.expect('rep projection keeps own sales price',pg_temp.run('rep',pg_temp.c1($$select data->'lines'->0->>'price' from sales_private_page('C1','','',500) where id='price_good'$$)),'950');
select pg_temp.expect('rep can still write own sale in privacy mode',pg_temp.repw('invoices:privacy_sale','{"rep":"محمد","date":"2026-03-01","type":"sale","pay":"credit","lines":[{"item":"privacy_item","qty":1,"price":100}]}'),'rows:1');
select pg_temp.expect('owner raw purchase unchanged',pg_temp.run('boss',$$select data->'lines'->0->>'price' from records where id='privacy_purchase'$$),'50');
select pg_temp.expect('stranger cannot read private projection',pg_temp.run('x',pg_temp.c1($$select count(*)::text from sales_private_page('C1','','',500)$$)),'denied');
select pg_temp.expect('owner disables privacy without data rewrite',pg_temp.run('boss',pg_temp.c1($$select set_sales_privacy('C1',false)::text$$)),'false');
select pg_temp.expect('raw catalog again available to legacy rep',pg_temp.run('rep',$$select data->>'buyPrice' from records where id='privacy_item'$$),'50');



-- ALN-007: active independent company, same local record id in both tenants.
-- Use the already existing third company owned by the synthetic user x.
-- Previous admin tests are complete; remove the synthetic global admin role for this tenant test.
delete from app_admins where user_id='00000000-0000-0000-0000-00000000000c';
select pg_temp.expect('ALN-007 other owner creates own item with same local id',
 pg_temp.run('x',$$insert into records(company_id,kind,id,data) values ('33333333-3333-3333-3333-333333333333','items','it1','{"id":"it1","sellPrice":777}')$$),'rows:1');
select pg_temp.expect('ALN-007 owner sees only own item price',
 pg_temp.run('boss', $$select data->>'sellPrice' from records where kind='items' and id='it1'$$),'1000');
select pg_temp.expect('ALN-007 independent owner sees only own item price',
 pg_temp.run('x', $$select data->>'sellPrice' from records where kind='items' and id='it1'$$),'777');
select pg_temp.expect('ALN-007 representative cannot read other company records',
 pg_temp.run('rep',$$select count(*)::text from records where company_id='33333333-3333-3333-3333-333333333333'$$),'0');
select pg_temp.expect('ALN-007 other owner cannot update first company',
 pg_temp.run('x',pg_temp.c1($$update records set data='{}' where company_id='C1' and kind='items' and id='it1'$$)),'rows:0');
select pg_temp.expect('ALN-007 other owner cannot delete first company item',
 pg_temp.run('x',pg_temp.c1($$delete from records where company_id='C1' and kind='items' and id='it1'$$)),'rows:0');
select pg_temp.expect('ALN-007 other owner cannot insert into first company',
 pg_temp.run('x',pg_temp.c1($$insert into records(company_id,kind,id,data) values('C1','items','aln007_other','{}')$$)),'denied');
select pg_temp.expect('ALN-007 second tenant own backup',
 pg_temp.run('x',$$insert into backups(company_id,day,data) values('33333333-3333-3333-3333-333333333333','2026-03-01','synthetic')$$),'rows:1');
select pg_temp.expect('ALN-007 first owner cannot see second tenant backup',
 pg_temp.run('boss',$$select count(*)::text from backups where company_id='33333333-3333-3333-3333-333333333333'$$),'0');
select pg_temp.expect('ALN-007 first owner cannot delete second tenant backup',
 pg_temp.run('boss',$$delete from backups where company_id='33333333-3333-3333-3333-333333333333'$$),'rows:0');
select pg_temp.expect('ALN-007 first rep cannot reserve numbers in second tenant',
 pg_temp.run('rep',$$select take_no('33333333-3333-3333-3333-333333333333','sale',0)::text$$),'denied');
select pg_temp.expect('ALN-007 other owner cannot see first tenant audit',
 pg_temp.run('x',pg_temp.c1($$select count(*)::text from record_audit where company_id='C1'$$)),'0');
select pg_temp.expect('ALN-007 other owner cannot configure first tenant privacy',
 pg_temp.run('x',pg_temp.c1($$select set_sales_privacy('C1',true)::text$$)),'denied');
select pg_temp.expect('ALN-007 owner can query own active subscription',
 pg_temp.run('x',$$select company_active('33333333-3333-3333-3333-333333333333')::text$$),'true');
select pg_temp.expect('ALN-007 unrelated owner cannot query active subscription',
 pg_temp.run('boss',$$select company_active('33333333-3333-3333-3333-333333333333')::text$$),'false');
select pg_temp.expect('ALN-007 unrelated owner cannot query rejected queue count',
 pg_temp.run('x',pg_temp.c1($$select pending_rejects('C1')::text$$)),'0');
select pg_temp.expect('ALN-007 member can query own rejected queue count',
 pg_temp.run('rep',pg_temp.c1($$select pending_rejects('C1')::text$$)),
 (select count(*)::text from rejected_edits where company_id='11111111-1111-1111-1111-111111111111'));
select pg_temp.expect('ALN-007 nonmember write helper denies access',
 pg_temp.run('x',pg_temp.c1($$select rep_can_write('C1','seq','{}')::text$$)),'false');
select pg_temp.expect('ALN-007 anonymous cannot execute queue counter',
 has_function_privilege('anon','public.pending_rejects(uuid)','execute')::text,'false');
select pg_temp.expect('ALN-007 anonymous cannot execute subscription helper',
 has_function_privilege('anon','public.company_active(uuid)','execute')::text,'false');
select pg_temp.expect('ALN-007 anonymous cannot execute enrollment count',
 has_function_privilege('anon','public.pending_pos(uuid)','execute')::text,'false');
select pg_temp.expect('ALN-007 anonymous cannot execute membership helper',
 has_function_privilege('anon','public.is_member(uuid)','execute')::text,'false');

-- Reapplying schema with populated data must preserve every existing business row.
create or replace function pg_temp.business_snapshot() returns jsonb language sql stable as $snapshot$
select jsonb_build_object(
  'records', (select jsonb_agg(to_jsonb(r) order by company_id,kind,id) from public.records r),
  'companies', (select jsonb_agg(to_jsonb(c) order by id) from public.companies c),
  'members', (select jsonb_agg(to_jsonb(m) order by company_id,user_id) from public.members m),
  'users', (select jsonb_agg(to_jsonb(u) order by id) from auth.users u),
  'pos', (select jsonb_agg(to_jsonb(p) order by company_id,user_id) from public.pos_requests p),
  'collectors', (select jsonb_agg(to_jsonb(c) order by company_id,user_id) from public.collectors c),
  'counters', (select jsonb_agg(to_jsonb(c) order by company_id,key) from public.counters c),
  'backups', (select jsonb_agg(to_jsonb(b) order by company_id,day) from public.backups b),
  'rejected', (select jsonb_agg(to_jsonb(r) order by id) from public.rejected_edits r),
  'audit', (select jsonb_agg(to_jsonb(a) order by audit_id) from public.record_audit a),
  'periods', (select jsonb_agg(to_jsonb(p) order by company_id) from public.company_periods p),
  'write_controls', (select jsonb_agg(to_jsonb(w) order by company_id) from public.company_write_controls w)
)
$snapshot$;
create temp table before_schema_reapply as select pg_temp.business_snapshot() as state;
\ir ../../supabase.sql
select pg_temp.expect('schema reapply preserves populated business tables byte-for-byte logically',
  (select (state=pg_temp.business_snapshot())::text from before_schema_reapply), 'true');
