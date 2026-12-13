-- ALN-026 candidate: protect opening inputs after a period is closed.
-- This is NOT a complete period-close mechanism. Historical estimated costs,
-- account topology and car-location history need independent protection.
create or replace function alnoor_internal.guard_closed_opening_inputs()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c uuid; k text; previous jsonb; incoming jsonb; cutoff date;
begin
  if tg_op='DELETE' then c:=old.company_id; k:=old.kind;
  else c:=new.company_id; k:=new.kind; end if;
  if k not in ('items','settings') then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  perform 1 from public.companies where id=c for share;
  select closed_through into cutoff from public.company_periods where company_id=c;
  if cutoff is null then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  if tg_op<>'INSERT' and not old.deleted then previous:=old.data; end if;
  if tg_op<>'DELETE' and not new.deleted then incoming:=new.data; end if;
  -- BEFORE INSERT also runs for upsert. Compare against the existing row.
  if tg_op='INSERT' then
    select r.data into previous from public.records r
      where r.company_id=c and r.kind=k and r.id=new.id and not r.deleted;
  end if;
  if k='items' then
    if coalesce(nullif(previous->>'openQty','')::numeric,0) is distinct from coalesce(nullif(incoming->>'openQty','')::numeric,0)
      or coalesce(nullif(previous->>'openCost','')::numeric,0) is distinct from coalesce(nullif(incoming->>'openCost','')::numeric,0) then
      raise exception 'أرصدة أول المدة محمية بعد إقفال الفترة' using errcode='23514';
    end if;
  elsif k='settings' then
    if previous->>'startDate' is distinct from incoming->>'startDate'
       or previous->>'currency' is distinct from incoming->>'currency'
       or previous->>'currency2' is distinct from incoming->>'currency2' then
      raise exception 'بداية الفترة والعملات محمية بعد الإقفال' using errcode='23514';
    end if;
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function alnoor_internal.guard_closed_opening_inputs() from public,anon,authenticated;
drop trigger if exists aln026_closed_opening_inputs on public.records;
create trigger aln026_closed_opening_inputs before insert or update or delete on public.records
for each row execute function alnoor_internal.guard_closed_opening_inputs();
