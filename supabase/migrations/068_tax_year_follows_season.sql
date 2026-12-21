-- OpenSpec change make-tax-year-follow-season (#250, design D3): the database
-- resolves the intake's year rules with the case's tax year,
-- coalesce(case.season, workspace.current_season) − 1.
--
-- A show-if `gte`/`lte` value and a question's `min`/`max` may each be a JSON
-- number (a fixed value, as before) or {"taxYear": <int>}, an offset from the
-- case's tax year. The catalogue still holds plain numbers when this file is
-- applied (069 brings the offsets), so behaviour is unchanged until then.
--
--   1. intake_fields gains min_tax_year_offset and max_tax_year_offset, and a
--      new workspace starts in season 2026 (design D8).
--   2. intake_bound_ok: new. A number, or an object whose only key is taxYear,
--      a whole number.
--   3. intake_show_if_ok: verbatim from 027, with gte/lte taking either form.
--   4. put_intake_field: verbatim from 027, with min/max taking either form;
--      an offset lands in its own column. Anything else is VT007 VALIDATION.
--   5. case_tax_year: new.
--   6. intake_holds: verbatim from 027, with p_tax_year; a relative value with
--      no tax year never holds.
--   7. check_intake_value: verbatim from 027, with p_tax_year; a relative
--      bound with no tax year refuses, and group members use the same year.
--   8. intake_visible and intake_missing (011) and household_rows (050): with
--      p_tax_year, passed down to intake_holds.
--   9. The callers pass vitally_private.case_tax_year(p_case): check_related
--      and act_update_contact (023), act_submit (032); act_save_preparer_fields
--      (050) passes the season it already reads, minus one.
--  10. The old signatures are dropped. A search of supabase/migrations/ found
--      no caller outside the functions redefined here.
--
-- Changed lines are marked `-- 068`. Every statement can be applied again.

-- 1. -------------------------------------------------------------------------
alter table vitally_private.intake_fields add column if not exists min_tax_year_offset int; -- 068
alter table vitally_private.intake_fields add column if not exists max_tax_year_offset int; -- 068
-- Design D8: 010's default 2025 would give a new workspace tax year 2024. A
-- new workspace starts in season 2026; no existing row changes.
alter table public.workspaces alter column current_season set default 2026; -- 068

-- 2. -------------------------------------------------------------------------
-- A bound the loader accepts: a JSON number, or {"taxYear": n} with n a whole
-- number of at most four digits (so the int cast never overflows).
create or replace function vitally_private.intake_bound_ok(p_bound jsonb) returns boolean
language sql immutable security definer set search_path='' as $$
 -- Always true or false, never null: an object without taxYear is refused,
 -- because `not null` inside put_intake_field's OR chain would not raise.
 select coalesce(case pg_catalog.jsonb_typeof(p_bound)
  when 'number' then true
  when 'object' then p_bound ? 'taxYear'
   and pg_catalog.jsonb_typeof(p_bound->'taxYear') = 'number'
   and (p_bound->>'taxYear') ~ '^-?[0-9]{1,4}$'
   and (select count(*) from pg_catalog.jsonb_object_keys(p_bound)) = 1
  else false end, false)
$$;

-- 3. -------------------------------------------------------------------------
-- intake_show_if_ok: 027's, with a gte/lte value a number or {taxYear: n}.
create or replace function vitally_private.intake_show_if_ok(p_show_if jsonb) returns boolean
language plpgsql immutable security definer set search_path='' as $$
declare c jsonb; g jsonb;
begin
 if jsonb_typeof(coalesce(p_show_if, '[]'::jsonb)) <> 'array' then
  return false;
 end if;
 for c in select value from jsonb_array_elements(coalesce(p_show_if, '[]'::jsonb)) loop
  if jsonb_typeof(c) is distinct from 'object' then
   return false;
  end if;
  case coalesce(c->>'op', '')
   when 'eq', 'ne', 'filled' then
    if jsonb_typeof(c->'field') is distinct from 'string' then
     return false;
    end if;
   when 'gte', 'lte' then
    if jsonb_typeof(c->'field') is distinct from 'string' or not coalesce(vitally_private.intake_bound_ok(c->'value'), false) then -- 068
     return false;
    end if;
   when 'any' then
    if jsonb_typeof(c->'groups') is distinct from 'array' or jsonb_array_length(c->'groups') = 0 then
     return false;
    end if;
    for g in select value from jsonb_array_elements(c->'groups') loop
     if jsonb_typeof(g) is distinct from 'array' or jsonb_array_length(g) = 0
      or not vitally_private.intake_show_if_ok(g) then
      return false;
     end if;
    end loop;
   else
    return false;
  end case;
 end loop;
 return true;
end;
$$;

-- 4. -------------------------------------------------------------------------
-- put_intake_field: 027's, with a min/max a number or {taxYear: n}.
create or replace function vitally_private.put_intake_field(p_version smallint,p_question jsonb,p_step smallint,p_group text)
returns void language plpgsql security definer set search_path='' as $$
declare v_id text; v_type text; v_field_id text;
begin
 v_id = p_question->>'id';
 v_type = p_question->>'type';
 if jsonb_typeof(p_question) is distinct from 'object'
  or jsonb_typeof(p_question->'id') is distinct from 'string' or v_id !~ '^[a-z][a-z0-9_]*$'
  or v_type is null or v_type not in ('text','longtext','signature','email','phone','zip','date','year',
   'number','choice','multi','who','yesno','group','id')
  or (p_group is not null and v_type = 'group')
  or (v_type = 'id' and p_group is null)
  or jsonb_typeof(coalesce(p_question->'required', 'false'::jsonb)) <> 'boolean'
  or jsonb_typeof(coalesce(p_question->'showIf', '[]'::jsonb)) <> 'array'
  or not vitally_private.intake_bound_ok(coalesce(p_question->'min', '0'::jsonb)) -- 068
  or not vitally_private.intake_bound_ok(coalesce(p_question->'max', '0'::jsonb)) -- 068
  or (v_type in ('choice','multi','who','yesno') and (jsonb_typeof(p_question->'options') is distinct from 'array'
   or jsonb_array_length(p_question->'options') = 0
   or exists(select 1 from jsonb_array_elements(p_question->'options') o where jsonb_typeof(o->'value') is distinct from 'string')))
  or (v_type = 'group' and (jsonb_typeof(p_question->'fields') is distinct from 'array'
   or jsonb_array_length(p_question->'fields') = 0))
  or not vitally_private.intake_show_if_ok(coalesce(p_question->'showIf', '[]'::jsonb)) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_field_id = case when p_group is null then v_id else p_group || '.' || v_id end;
 if exists(select 1 from vitally_private.intake_fields f where f.version = p_version and f.field_id = v_field_id) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 insert into vitally_private.intake_fields
  (version, field_id, type, options, max_length, min_value, max_value, required_to_submit, show_if, step, group_id, sensitive,
   min_tax_year_offset, max_tax_year_offset) -- 068
 values (
  p_version, v_field_id, v_type,
  case when p_question ? 'options'
   then array(select o->>'value' from jsonb_array_elements(p_question->'options') with ordinality as e(o, n) order by n) end,
  case v_type when 'text' then 200 when 'signature' then 200 when 'longtext' then 5000 when 'email' then 254 end,
  case when jsonb_typeof(p_question->'min') = 'number' then (p_question->>'min')::int end, -- 068
  case when jsonb_typeof(p_question->'max') = 'number' then (p_question->>'max')::int end, -- 068
  coalesce((p_question->>'required')::boolean, false),
  coalesce(p_question->'showIf', '[]'::jsonb),
  p_step, p_group, v_type = 'phone',
  (p_question->'min'->>'taxYear')::int, (p_question->'max'->>'taxYear')::int); -- 068
end;
$$;

-- 5. -------------------------------------------------------------------------
-- A case's tax year: its season − 1, or for a draft (no season yet) its
-- workspace's current season − 1.
create or replace function vitally_private.case_tax_year(p_case public.cases) returns int
language sql stable security definer set search_path='' as $$
 select coalesce(p_case.season,
  (select w.current_season from public.workspaces w where w.id = p_case.workspace_id))::int - 1
$$;

-- 6. -------------------------------------------------------------------------
-- intake_holds: 027's, with p_tax_year. A gte/lte value is the number itself,
-- or p_tax_year plus its taxYear offset; when that is null the condition does
-- not hold (bool_and would otherwise skip a null).
create or replace function vitally_private.intake_holds(p_show_if jsonb,p_merged jsonb,p_tax_year int) returns boolean -- 068
language sql immutable security definer set search_path='' as $$
 select coalesce(pg_catalog.bool_and(
  case c->>'op'
   when 'filled' then vitally_private.intake_answered(p_merged->(c->>'field'))
   when 'eq' then coalesce(case when pg_catalog.jsonb_typeof(p_merged->(c->>'field')) = 'array'
    then (p_merged->(c->>'field')) @> pg_catalog.jsonb_build_array(c->'value')
    else (p_merged->(c->>'field')) = (c->'value') end, false)
   when 'ne' then vitally_private.intake_answered(p_merged->(c->>'field'))
    and not coalesce(case when pg_catalog.jsonb_typeof(p_merged->(c->>'field')) = 'array'
     then (p_merged->(c->>'field')) @> pg_catalog.jsonb_build_array(c->'value')
     else (p_merged->(c->>'field')) = (c->'value') end, false)
   when 'gte' then case when pg_catalog.jsonb_typeof(p_merged->(c->>'field')) = 'string'
     and (p_merged->>(c->>'field')) ~ '^(0|[1-9][0-9]*)$'
    then coalesce((p_merged->>(c->>'field'))::numeric >= case pg_catalog.jsonb_typeof(c->'value') -- 068
      when 'number' then (c->>'value')::numeric -- 068
      when 'object' then p_tax_year + (c->'value'->>'taxYear')::int end, false) else false end -- 068
   when 'lte' then case when pg_catalog.jsonb_typeof(p_merged->(c->>'field')) = 'string'
     and (p_merged->>(c->>'field')) ~ '^(0|[1-9][0-9]*)$'
    then coalesce((p_merged->>(c->>'field'))::numeric <= case pg_catalog.jsonb_typeof(c->'value') -- 068
      when 'number' then (c->>'value')::numeric -- 068
      when 'object' then p_tax_year + (c->'value'->>'taxYear')::int end, false) else false end -- 068
   when 'any' then exists(select 1 from pg_catalog.jsonb_array_elements(coalesce(c->'groups', '[]'::jsonb)) g
    where vitally_private.intake_holds(g, p_merged, p_tax_year)) -- 068
   else false end), true)
 from pg_catalog.jsonb_array_elements(coalesce(p_show_if, '[]'::jsonb)) c
$$;

-- 7. -------------------------------------------------------------------------
-- check_intake_value: 027's, with p_tax_year. A year or number bound is the
-- fixed value or p_tax_year plus the offset; a relative bound with no tax year
-- refuses.
create or replace function vitally_private.check_intake_value(p_field vitally_private.intake_fields,p_value jsonb,p_tax_year int) -- 068
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v text;
 v_member jsonb;
 v_key text;
 v_item jsonb;
 v_sub vitally_private.intake_fields;
 v_year int; v_month int; v_day int;
 v_min int = coalesce(p_field.min_value, p_tax_year + p_field.min_tax_year_offset); -- 068
 v_max int = coalesce(p_field.max_value, p_tax_year + p_field.max_tax_year_offset); -- 068
 v_unresolved boolean = (p_field.min_value is null and p_field.min_tax_year_offset is not null and p_tax_year is null) -- 068
  or (p_field.max_value is null and p_field.max_tax_year_offset is not null and p_tax_year is null); -- 068
begin
 if p_value is null or jsonb_typeof(p_value) = 'null' or p_value = '""'::jsonb or p_value = '[]'::jsonb then
  return true;
 end if;
 if p_field.type = 'id' then
  return jsonb_typeof(p_value) = 'string' and (p_value#>>'{}') ~ '^[0-9a-f]{32}$';
 end if;
 if p_field.type = 'group' then
  if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 10 then
   return false;
  end if;
  for v_member in select value from jsonb_array_elements(p_value) loop
   if jsonb_typeof(v_member) <> 'object' then
    return false;
   end if;
   for v_key, v_item in select key, value from jsonb_each(v_member) loop
    select * into v_sub from vitally_private.intake_fields s
     where s.version = p_field.version and s.group_id = p_field.field_id and s.field_id = p_field.field_id || '.' || v_key;
    if not found or not vitally_private.check_intake_value(v_sub, v_item, p_tax_year) then -- 068
     return false;
    end if;
   end loop;
  end loop;
  -- Every member needs a well-formed id and no two share one. The per-key loop
  -- above cannot decide this: it reads "" as unset before any type branch.
  if exists(select 1 from jsonb_array_elements(p_value) m
    where jsonb_typeof(m->'member_id') is distinct from 'string' or (m->>'member_id') !~ '^[0-9a-f]{32}$')
   or (select count(distinct m->>'member_id') from jsonb_array_elements(p_value) m) <> jsonb_array_length(p_value) then
   return false;
  end if;
  return true;
 end if;
 if p_field.type in ('multi', 'who') then
  if jsonb_typeof(p_value) <> 'array'
   or exists(select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'string') then
   return false;
  end if;
  if (select count(distinct e) from jsonb_array_elements_text(p_value) e) <> jsonb_array_length(p_value)
   or exists(select 1 from jsonb_array_elements_text(p_value) e where e <> all(coalesce(p_field.options, array[]::text[])))
   or (p_field.type = 'who' and p_value ? 'none' and jsonb_array_length(p_value) > 1) then
   return false;
  end if;
  return true;
 end if;
 if jsonb_typeof(p_value) <> 'string' then
  return false;
 end if;
 v = p_value#>>'{}';
 case p_field.type
  when 'text', 'signature', 'longtext' then
   return vitally_private.js_length(v) <= p_field.max_length;
  when 'email' then
   -- Deliberately loose: at most 254 characters, exactly one "@", something on both sides.
   return vitally_private.js_length(v) <= 254 and length(v) - length(replace(v, '@', '')) = 1
    and left(v, 1) <> '@' and right(v, 1) <> '@';
  when 'phone' then
   -- Every non-digit is dropped first, so "(215) 555-0100" is ten digits.
   return length(regexp_replace(v, '[^0-9]', '', 'g')) = 10;
  when 'zip' then
   return v ~ '^[0-9]{5}$';
  when 'year' then
   if v !~ '^[0-9]{4}$' or v_unresolved then -- 068
    return false;
   end if;
   return (v_min is null or v::int >= v_min) -- 068
    and (v_max is null or v::int <= v_max); -- 068
  when 'date' then
   if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return false;
   end if;
   v_year = substr(v, 1, 4)::int; v_month = substr(v, 6, 2)::int; v_day = substr(v, 9, 2)::int;
   -- The browser's Date.UTC reads years 0-99 as 1900-1999, so they never round-trip.
   return v_year >= 100 and v_month between 1 and 12 and v_day >= 1
    and v_day <= extract(day from (make_date(v_year, v_month, 1) + interval '1 month' - interval '1 day'));
  when 'number' then
   if v !~ '^[0-9]+$' or v_unresolved then -- 068
    return false;
   end if;
   if v_min is not null or v_max is not null then -- 068
    return v::numeric >= coalesce(v_min, 0) and (v_max is null or v::numeric <= v_max); -- 068
   end if;
   return length(v) <= 6;
  when 'choice', 'yesno' then
   return v = any(coalesce(p_field.options, array[]::text[]));
  else
   return false;
 end case;
end;
$$;

-- 8. -------------------------------------------------------------------------
-- intake_visible: 011's, with p_tax_year.
-- `p_contact` holds the contact fields keyed by field id (tp_phone, sp_phone,
-- best_contact_time, best_contact_note); they override the answers.
create or replace function vitally_private.intake_visible(p_version smallint,p_field_id text,p_answers jsonb,p_contact jsonb,p_tax_year int) -- 068
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select vitally_private.intake_holds(f.show_if, coalesce(p_answers, '{}'::jsonb) || coalesce(p_contact, '{}'::jsonb), p_tax_year) -- 068
  from vitally_private.intake_fields f where f.version = p_version and f.field_id = p_field_id), false)
$$;

-- intake_missing: 011's, with p_tax_year.
-- The required, visible, unanswered fields, as missingToSubmit names them
-- ("tp_phone", "hh", "hh[0].dob"). A group's members are checked only while
-- the group is shown.
create or replace function vitally_private.intake_missing(p_version smallint,p_answers jsonb,p_contact jsonb,p_tax_year int) -- 068
returns text[] language plpgsql stable security definer set search_path='' as $$
declare v_merged jsonb = coalesce(p_answers, '{}'::jsonb) || coalesce(p_contact, '{}'::jsonb);
 v_field vitally_private.intake_fields;
 v_sub vitally_private.intake_fields;
 v_members jsonb;
 v_missing text[] = array[]::text[];
 i int;
begin
 for v_field in select * from vitally_private.intake_fields f
  where f.version = p_version and f.group_id is null order by f.step, f.field_id loop
  if not vitally_private.intake_holds(v_field.show_if, v_merged, p_tax_year) then -- 068
   continue;
  end if;
  if v_field.type = 'group' then
   v_members = case when jsonb_typeof(v_merged->v_field.field_id) = 'array' then v_merged->v_field.field_id else '[]'::jsonb end;
   if v_field.required_to_submit and jsonb_array_length(v_members) = 0 then
    v_missing = v_missing || v_field.field_id;
   end if;
   for i in 0 .. jsonb_array_length(v_members) - 1 loop
    for v_sub in select * from vitally_private.intake_fields s
     where s.version = p_version and s.group_id = v_field.field_id and s.required_to_submit order by s.field_id loop
     if not vitally_private.intake_answered(v_members->i->substr(v_sub.field_id, length(v_field.field_id) + 2)) then
      v_missing = v_missing || format('%s[%s].%s', v_field.field_id, i, substr(v_sub.field_id, length(v_field.field_id) + 2));
     end if;
    end loop;
   end loop;
  elsif v_field.required_to_submit and not vitally_private.intake_answered(v_merged->v_field.field_id) then
   v_missing = v_missing || v_field.field_id;
  end if;
 end loop;
 return v_missing;
end;
$$;

-- household_rows: 050's, with p_tax_year.
create or replace function vitally_private.household_rows(p_version smallint,p_answers jsonb,p_tax_year int) -- 068
returns int language sql stable security definer set search_path='' as $$
 select case when vitally_private.intake_visible(p_version,'hh',p_answers,'{}'::jsonb,p_tax_year) -- 068
   and pg_catalog.jsonb_typeof(p_answers->'hh')='array'
  then least(pg_catalog.jsonb_array_length(p_answers->'hh'),4) else 0 end;
$$;

-- 9. -------------------------------------------------------------------------
-- check_related: 023's, with the case's tax year passed to check_intake_value.
create or replace function vitally_private.check_related(p_case public.cases,p_type text,p_payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 case p_type
  when 'SAVE_ANSWERS' then
    if exists(select 1 from jsonb_each(p_payload->'answers') a
     left join vitally_private.intake_fields f on f.version = p_case.intake_version and f.group_id is null and f.field_id = a.key
     where f.field_id is null
      or (vitally_private.intake_answered(a.value)
       and not vitally_private.check_intake_value(f, a.value, vitally_private.case_tax_year(p_case)))) then -- 068
     raise sqlstate 'VT007' using message='VALIDATION';
    end if;
   if p_payload ? 'visited' then
    if exists(select 1 from jsonb_array_elements_text(p_payload->'visited') v
     where not exists(select 1 from vitally_private.intake_substeps s where s.version = p_case.intake_version and s.id = v)) then
     raise sqlstate 'VT007' using message='VALIDATION';
    end if;
   end if;
  when 'RESPOND_DOCUMENT','RECORD_DOCUMENT_RESPONSE','VERIFY_DOCUMENT','ESCALATE_CONTACT' then
   if not exists(select 1 from public.document_requests r where r.workspace_id=p_case.workspace_id
    and r.case_id=p_case.id and r.id=vitally_private.payload_uuid(p_payload,'requestId')) then
    raise sqlstate 'VT007' using message='VALIDATION';
   end if;
  when 'RECORD_CONTACT','RESOLVE_FOLLOWUP' then
   if not exists(select 1 from public.admin_followups t where t.workspace_id=p_case.workspace_id
    and t.case_id=p_case.id and t.id=vitally_private.payload_uuid(p_payload,'followupId')) then
    raise sqlstate 'VT007' using message='VALIDATION';
   end if;
  when 'SET_DOCUMENT_CARD','SET_DOCUMENT_GROUP' then
   if not exists(
    select 1 from vitally_private.document_card_rules() r
    where r.rule_id = split_part(p_payload->>'slotId','.',1)
     and case when r.card_type='person'
      then substr(p_payload->>'slotId', length(r.rule_id)+2) ~ '^(tp|sp|hh\.[0-9a-f]{32})$'
      else substr(p_payload->>'slotId', length(r.rule_id)+2) = 'household' end) then
    raise sqlstate 'VT007' using message='VALIDATION';
   end if;
  else null;
 end case;
end;
$$;

-- act_update_contact: 023's, with the case's tax year passed to check_intake_value.
create or replace function vitally_private.act_update_contact(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_field vitally_private.intake_fields;
 v_key text;
 v_value jsonb;
begin
 for v_key, v_value in select a.key, a.value from jsonb_each(p_payload) a loop
  select * into v_field from vitally_private.intake_fields f
   where f.version=p_case.intake_version and f.group_id is null
    and f.field_id=case v_key when 'bestContactTime' then 'best_contact_time' when 'bestContactNote' then 'best_contact_note' end;
  if not found or (vitally_private.intake_answered(v_value)
   and not vitally_private.check_intake_value(v_field,v_value,vitally_private.case_tax_year(p_case))) then -- 068
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
 end loop;
 insert into public.case_contacts as cc (workspace_id, case_id, best_contact_time, best_contact_note, updated_at)
 values (p_case.workspace_id, p_case.id,
  case when vitally_private.intake_answered(p_payload->'bestContactTime')
   then array(select jsonb_array_elements_text(p_payload->'bestContactTime')) end,
  case when vitally_private.intake_answered(p_payload->'bestContactNote')
   then p_payload->>'bestContactNote' end,
  now())
 on conflict (case_id) do update set
  best_contact_time = case when p_payload ? 'bestContactTime' then excluded.best_contact_time else cc.best_contact_time end,
  best_contact_note = case when p_payload ? 'bestContactNote' then excluded.best_contact_note else cc.best_contact_note end,
  updated_at = now();
 return jsonb_build_object('detail',jsonb_build_object('fields',to_jsonb(vitally_private.payload_keys(p_payload))));
end;
$$;

-- act_submit: 032's, with the case's tax year passed to intake_missing.
create or replace function vitally_private.act_submit(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_answers jsonb=p_case.answers;
 v_number integer;
 v_contact jsonb;
begin
 if p_case.stage<>'draft' then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
  select jsonb_strip_nulls(jsonb_build_object('tp_phone', c.phone, 'sp_phone', c.spouse_phone,
    'best_contact_time', to_jsonb(c.best_contact_time), 'best_contact_note', c.best_contact_note))
   into v_contact from public.case_contacts c where c.case_id=p_case.id;
  if cardinality(vitally_private.intake_missing(p_case.intake_version, v_answers, coalesce(v_contact, '{}'::jsonb),
    vitally_private.case_tax_year(p_case))) > 0 then -- 068
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
  -- 032: the office has already screened a client it entered itself.
  update public.cases set stage=case when p_case.owner_user_id is null then 'screening' else 'received' end
   where id=p_case.id returning client_number into v_number;
  return jsonb_build_object('detail',jsonb_build_object('clientNumber',v_number),
   'message',case when p_case.owner_user_id is null
     then 'PCDC started reviewing your application. We may call you.'
     else 'Application received. A volunteer will check your information and documents.' end);
end;
$$;

-- act_save_preparer_fields: 050's, with the tax year (the season it already
-- reads, minus one) passed to household_rows.
create or replace function vitally_private.act_save_preparer_fields(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_fields jsonb:=p_payload->'fields';
 v_based bigint:=(p_payload->>'basedOnVersion')::bigint;
 v_old jsonb;
 v_stored bigint;
 v_version bigint;
 v_season int;
 v_hh int:=0;
 v_changed jsonb;
begin
 if p_case.stage not in ('preparing','corrections_required') then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 perform vitally_private.require_case_preparer(p_case,p_person);
 select s.fields,s.version into v_old,v_stored from public.preparer_shaded_fields s where s.case_id=p_case.id for update;
 if coalesce(v_stored,0)<>v_based then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 select coalesce(p_case.season,w.current_season) into v_season from public.workspaces w where w.id=p_case.workspace_id;
 if v_fields ? 'infoDisallowedYear' and (v_season is null or (v_fields->>'infoDisallowedYear')::int>=v_season) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 -- 050: the rows the household list shows now, at most the four the form has.
 v_hh:=vitally_private.household_rows(p_case.intake_version,p_case.answers,v_season-1); -- 068
 if exists(select 1 from jsonb_object_keys(v_fields) k
   where k~'^household[1-4]' and substring(k from 10 for 1)::int>v_hh) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 -- 050: cells of hidden rows are kept as stored.
 v_fields:=v_fields||coalesce((select jsonb_object_agg(o.key,o.value) from jsonb_each(coalesce(v_old,'{}'::jsonb)) o
   where o.key~'^household[1-4]' and substring(o.key from 10 for 1)::int>v_hh),'{}'::jsonb);
 insert into public.preparer_shaded_fields as s(workspace_id,case_id,fields,version,updated_by_person_id)
 values(p_case.workspace_id,p_case.id,v_fields,1,p_person.id)
 on conflict (case_id) do update set fields=excluded.fields,version=s.version+1,
  updated_by_person_id=excluded.updated_by_person_id,updated_at=now()
 returning s.version into v_version;
 select coalesce(jsonb_agg(d.k order by d.k collate "C"),'[]'::jsonb) into v_changed from (
  select coalesce(o.key,n.key) as k
  from jsonb_each(coalesce(v_old,'{}'::jsonb)) o full join jsonb_each(v_fields) n on n.key=o.key
  where o.value is distinct from n.value) d;
 return jsonb_build_object('detail',jsonb_build_object('changed',v_changed,'version',v_version));
end;
$$;

-- 10. ------------------------------------------------------------------------
drop function if exists vitally_private.intake_holds(jsonb,jsonb);
drop function if exists vitally_private.check_intake_value(vitally_private.intake_fields,jsonb);
drop function if exists vitally_private.intake_visible(smallint,text,jsonb,jsonb);
drop function if exists vitally_private.intake_missing(smallint,jsonb,jsonb);
drop function if exists vitally_private.household_rows(smallint,jsonb);

revoke all on all functions in schema vitally_private from public,anon,authenticated,service_role;
