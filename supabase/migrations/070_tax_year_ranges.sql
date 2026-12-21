-- OpenSpec change add-13614c-rev-10-2026 (#42, design D1, D2, D6, D8): the
-- database applies the catalogue's tax-year ranges, and the shaded keys of the
-- case's tax year, as the browser does.
--
-- A question limited to tax years carries a show-if condition
-- {"op":"taxYear","from":2026} / {"op":"taxYear","to":2025} (inclusive fixed
-- years, at least one bound); an option carries "taxYears":{"from":…,"to":…}.
-- The catalogue that uses them (071) comes after this file: 068's loader
-- refuses both.
--
--   1. intake_fields gains option_tax_years jsonb: option value → {from, to},
--      null when no option of the field is limited.
--   2. intake_tax_years_ok: new. A range is an object with a whole four-digit
--      `from` and/or `to` (at least one), from <= to, and no other key.
--   3. intake_show_if_ok: 068's, with the `taxYear` op.
--   4. put_intake_field: 068's, refusing a malformed option range and storing
--      the ranges in option_tax_years.
--   5. intake_holds: 068's, with `taxYear`: holds when p_tax_year is not null
--      and within the bounds.
--   6. intake_offered: new. False only for a string value whose option the
--      field limits to tax years that exclude p_tax_year (or p_tax_year is
--      null); any other value is left to check_intake_value.
--   7. check_intake_value: 068's, refusing a choice, or an element of a multi
--      or who value, that intake_offered refuses (design D2).
--   8. intake_missing: 068's. A top-level value the tax year doesn't offer is
--      dropped before visibility and the required check, as offeredAnswers
--      does in the browser: a single choice is removed, a multi keeps its
--      offered elements (none left counts as unanswered).
--   9. check_preparer_fields: 039's, with the union of both tax years' keys
--      (Qualified overtime, its count and 1098-VLI added), so every stored
--      row stays valid. shaded_keys(int): new, the keys of one tax year
--      (design D6): 106 for 2025 and earlier, 103 from 2026.
--  10. act_save_preparer_fields: 068's, refusing a key outside
--      shaded_keys(case_tax_year(p_case)) with VALIDATION.
--
-- Callers of each replaced function (a search of supabase/migrations/, the
-- latest definition of each caller), all unchanged here unless listed above:
--   intake_show_if_ok        put_intake_field (068 → 070), itself (`any`)
--   intake_holds             intake_visible (068), intake_missing (068 → 070),
--                            itself (`any`)
--   put_intake_field         load_intake_catalogue (015)
--   check_intake_value       check_related (068), act_update_contact (068),
--                            itself (group members)
--   intake_missing           act_submit (068)
--   check_preparer_fields    the preparer_shaded_fields_fields_shape table
--                            check (039), check_payload (056)
--   act_save_preparer_fields vitally_apply_action (066)
-- Signatures are unchanged, so no caller is redefined.
--
-- intake_visible (household_rows' only reader) is not replaced: no show-if of
-- the household group reads a field with limited options.
--
-- Changed lines are marked `-- 070`. Every statement can be applied again.

-- 1. -------------------------------------------------------------------------
alter table vitally_private.intake_fields add column if not exists option_tax_years jsonb; -- 070

-- 2. -------------------------------------------------------------------------
-- A tax-year range: `from` and/or `to`, each a whole four-digit year, from <=
-- to. `p_keys` names the keys allowed (a show-if condition also has `op`).
-- Always true or false, never null. The CASE keeps every cast behind its check.
create or replace function vitally_private.intake_tax_years_ok(p_range jsonb,p_keys text[]) returns boolean
language sql immutable security definer set search_path='' as $$
 select case
  when pg_catalog.jsonb_typeof(p_range) is distinct from 'object' then false
  when not (p_range ? 'from' or p_range ? 'to') then false
  when exists(select 1 from pg_catalog.jsonb_object_keys(p_range) k where k <> all(p_keys)) then false
  when p_range ? 'from' and (pg_catalog.jsonb_typeof(p_range->'from') is distinct from 'number'
   or (p_range->>'from') !~ '^[0-9]{4}$') then false
  when p_range ? 'to' and (pg_catalog.jsonb_typeof(p_range->'to') is distinct from 'number'
   or (p_range->>'to') !~ '^[0-9]{4}$') then false
  when p_range ? 'from' and p_range ? 'to' then (p_range->>'from')::int <= (p_range->>'to')::int
  else true end
$$;

-- 3. -------------------------------------------------------------------------
-- intake_show_if_ok: 068's, with the taxYear op.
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
    if jsonb_typeof(c->'field') is distinct from 'string' or not coalesce(vitally_private.intake_bound_ok(c->'value'), false) then
     return false;
    end if;
   when 'taxYear' then -- 070
    if not vitally_private.intake_tax_years_ok(c, array['op','from','to']) then -- 070
     return false; -- 070
    end if; -- 070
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
-- put_intake_field: 068's, with option ranges checked and stored.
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
  or not vitally_private.intake_bound_ok(coalesce(p_question->'min', '0'::jsonb))
  or not vitally_private.intake_bound_ok(coalesce(p_question->'max', '0'::jsonb))
  or (v_type in ('choice','multi','who','yesno') and (jsonb_typeof(p_question->'options') is distinct from 'array'
   or jsonb_array_length(p_question->'options') = 0
   or exists(select 1 from jsonb_array_elements(p_question->'options') o where jsonb_typeof(o->'value') is distinct from 'string')))
  or (case when jsonb_typeof(p_question->'options') = 'array' then exists( -- 070
   select 1 from jsonb_array_elements(p_question->'options') o -- 070
   where jsonb_typeof(o) = 'object' and o ? 'taxYears' -- 070
    and not vitally_private.intake_tax_years_ok(o->'taxYears', array['from','to'])) else false end) -- 070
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
   min_tax_year_offset, max_tax_year_offset, option_tax_years) -- 070
 values (
  p_version, v_field_id, v_type,
  case when p_question ? 'options'
   then array(select o->>'value' from jsonb_array_elements(p_question->'options') with ordinality as e(o, n) order by n) end,
  case v_type when 'text' then 200 when 'signature' then 200 when 'longtext' then 5000 when 'email' then 254 end,
  case when jsonb_typeof(p_question->'min') = 'number' then (p_question->>'min')::int end,
  case when jsonb_typeof(p_question->'max') = 'number' then (p_question->>'max')::int end,
  coalesce((p_question->>'required')::boolean, false),
  coalesce(p_question->'showIf', '[]'::jsonb),
  p_step, p_group, v_type = 'phone',
  (p_question->'min'->>'taxYear')::int, (p_question->'max'->>'taxYear')::int,
  case when jsonb_typeof(p_question->'options') = 'array' then ( -- 070
   select jsonb_object_agg(o->>'value', o->'taxYears') from jsonb_array_elements(p_question->'options') o -- 070
   where jsonb_typeof(o) = 'object' and o ? 'taxYears') end); -- 070
end;
$$;

-- 5. -------------------------------------------------------------------------
-- intake_holds: 068's, with taxYear. It holds when p_tax_year is known and
-- within the bounds; with no tax year it never holds.
create or replace function vitally_private.intake_holds(p_show_if jsonb,p_merged jsonb,p_tax_year int) returns boolean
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
    then coalesce((p_merged->>(c->>'field'))::numeric >= case pg_catalog.jsonb_typeof(c->'value')
      when 'number' then (c->>'value')::numeric
      when 'object' then p_tax_year + (c->'value'->>'taxYear')::int end, false) else false end
   when 'lte' then case when pg_catalog.jsonb_typeof(p_merged->(c->>'field')) = 'string'
     and (p_merged->>(c->>'field')) ~ '^(0|[1-9][0-9]*)$'
    then coalesce((p_merged->>(c->>'field'))::numeric <= case pg_catalog.jsonb_typeof(c->'value')
      when 'number' then (c->>'value')::numeric
      when 'object' then p_tax_year + (c->'value'->>'taxYear')::int end, false) else false end
   when 'taxYear' then coalesce(p_tax_year >= coalesce((c->>'from')::int, p_tax_year) -- 070
    and p_tax_year <= coalesce((c->>'to')::int, p_tax_year), false) -- 070
   when 'any' then exists(select 1 from pg_catalog.jsonb_array_elements(coalesce(c->'groups', '[]'::jsonb)) g
    where vitally_private.intake_holds(g, p_merged, p_tax_year))
   else false end), true)
 from pg_catalog.jsonb_array_elements(coalesce(p_show_if, '[]'::jsonb)) c
$$;

-- 6. -------------------------------------------------------------------------
-- Whether the tax year offers this value of the field (design D2). False only
-- for a string whose option the field limits to tax years that exclude
-- p_tax_year, or limits at all when p_tax_year is null. Anything else (no
-- range, a value no option has, a non-string) is true: check_intake_value
-- decides those.
create or replace function vitally_private.intake_offered(p_field vitally_private.intake_fields,p_value jsonb,p_tax_year int) -- 070
returns boolean language sql immutable security definer set search_path='' as $$
 select case
  when pg_catalog.jsonb_typeof(p_value) is distinct from 'string' or p_field.option_tax_years is null
   or not (p_field.option_tax_years ? (p_value#>>'{}')) then true
  else coalesce(p_tax_year >= coalesce((p_field.option_tax_years->(p_value#>>'{}')->>'from')::int, p_tax_year)
   and p_tax_year <= coalesce((p_field.option_tax_years->(p_value#>>'{}')->>'to')::int, p_tax_year), false) end
$$;

-- 7. -------------------------------------------------------------------------
-- check_intake_value: 068's, refusing an option the tax year doesn't offer.
create or replace function vitally_private.check_intake_value(p_field vitally_private.intake_fields,p_value jsonb,p_tax_year int)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v text;
 v_member jsonb;
 v_key text;
 v_item jsonb;
 v_sub vitally_private.intake_fields;
 v_year int; v_month int; v_day int;
 v_min int = coalesce(p_field.min_value, p_tax_year + p_field.min_tax_year_offset);
 v_max int = coalesce(p_field.max_value, p_tax_year + p_field.max_tax_year_offset);
 v_unresolved boolean = (p_field.min_value is null and p_field.min_tax_year_offset is not null and p_tax_year is null)
  or (p_field.max_value is null and p_field.max_tax_year_offset is not null and p_tax_year is null);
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
    if not found or not vitally_private.check_intake_value(v_sub, v_item, p_tax_year) then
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
   or exists(select 1 from jsonb_array_elements(p_value) e where not vitally_private.intake_offered(p_field, e, p_tax_year)) -- 070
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
   if v !~ '^[0-9]{4}$' or v_unresolved then
    return false;
   end if;
   return (v_min is null or v::int >= v_min)
    and (v_max is null or v::int <= v_max);
  when 'date' then
   if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return false;
   end if;
   v_year = substr(v, 1, 4)::int; v_month = substr(v, 6, 2)::int; v_day = substr(v, 9, 2)::int;
   -- The browser's Date.UTC reads years 0-99 as 1900-1999, so they never round-trip.
   return v_year >= 100 and v_month between 1 and 12 and v_day >= 1
    and v_day <= extract(day from (make_date(v_year, v_month, 1) + interval '1 month' - interval '1 day'));
  when 'number' then
   if v !~ '^[0-9]+$' or v_unresolved then
    return false;
   end if;
   if v_min is not null or v_max is not null then
    return v::numeric >= coalesce(v_min, 0) and (v_max is null or v::numeric <= v_max);
   end if;
   return length(v) <= 6;
  when 'choice', 'yesno' then
   return v = any(coalesce(p_field.options, array[]::text[]))
    and vitally_private.intake_offered(p_field, p_value, p_tax_year); -- 070
  else
   return false;
 end case;
end;
$$;

-- 8. -------------------------------------------------------------------------
-- intake_missing: 068's. A value the tax year doesn't offer counts as
-- unanswered, for the show-if conditions too (the browser's offeredAnswers).
-- The stored answers are not changed: only this function's copy.
create or replace function vitally_private.intake_missing(p_version smallint,p_answers jsonb,p_contact jsonb,p_tax_year int)
returns text[] language plpgsql stable security definer set search_path='' as $$
declare v_merged jsonb = coalesce(p_answers, '{}'::jsonb) || coalesce(p_contact, '{}'::jsonb);
 v_field vitally_private.intake_fields;
 v_sub vitally_private.intake_fields;
 v_members jsonb;
 v_missing text[] = array[]::text[];
 i int;
begin
 for v_field in select * from vitally_private.intake_fields f -- 070
  where f.version = p_version and f.group_id is null and f.option_tax_years is not null loop -- 070
  if jsonb_typeof(v_merged->v_field.field_id) = 'string' then -- 070
   if not vitally_private.intake_offered(v_field, v_merged->v_field.field_id, p_tax_year) then -- 070
    v_merged = v_merged - v_field.field_id; -- 070
   end if; -- 070
  elsif jsonb_typeof(v_merged->v_field.field_id) = 'array' then -- 070
   v_merged = jsonb_set(v_merged, array[v_field.field_id], (select coalesce(jsonb_agg(e order by n), '[]'::jsonb) -- 070
    from jsonb_array_elements(v_merged->v_field.field_id) with ordinality as x(e, n) -- 070
    where vitally_private.intake_offered(v_field, e, p_tax_year))); -- 070
  end if; -- 070
 end loop; -- 070
 for v_field in select * from vitally_private.intake_fields f
  where f.version = p_version and f.group_id is null order by f.step, f.field_id loop
  if not vitally_private.intake_holds(v_field.show_if, v_merged, p_tax_year) then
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

-- 9. -------------------------------------------------------------------------
-- check_preparer_fields: 039's, with the keys of every tax year (design D6),
-- so a row stored under either year's keys stays valid. Which keys a case may
-- save is act_save_preparer_fields' check, with shaded_keys below.
create or replace function vitally_private.check_preparer_fields(p jsonb) returns boolean
language plpgsql immutable security definer set search_path='' as $$
declare
 cells text[] := array['household1QualifyingChild','household1OwnSupport','household1LowIncome','household1SupportProvided','household1CostOfHome','household2QualifyingChild','household2OwnSupport','household2LowIncome','household2SupportProvided','household2CostOfHome','household3QualifyingChild','household3OwnSupport','household3LowIncome','household3SupportProvided','household3CostOfHome','household4QualifyingChild','household4OwnSupport','household4LowIncome','household4SupportProvided','household4CostOfHome'];
 boxes text[] := array['incomeW2s','incomeTips','income1099R','incomeQcd','incomeDisability','incomeSsaRrb','income1099G','incomeRefund','itemizedLastYear','itemizedLastYearYes','itemizedLastYearNo','income1099Int','income1099Div','income1099B','capitalLossCarryover','capitalLossCarryoverYes','capitalLossCarryoverNo','incomeAlimony','alimonyExcludedYes','alimonyExcludedNo','incomeRental','incomeRentalExpense','incomeW2G','incomeScheduleC','income1099Misc','income1099Nec','income1099K','incomeReportedElsewhere','incomeScheduleCExpenses','incomeOther','deduction1098','deductionStandard','deductionItemized','expense1098E','expenseChildCare','expenseIra','expenseEducator','expenseAlimony','alimonyAdjustmentYes','alimonyAdjustmentNo','infoScholarship','info1098T','infoEducationCredit','infoHomeSale','infoHsaContributions','infoHsaDistributions','info1095A','infoEnergyImprovement','infoVehicleCredit','info1099C','info1099A','infoDisasterRelief','infoDisallowed','infoLitcReferral','infoEstimatedPayments','infoPriorRefundApplied','infoLastReturnAvailable','incomeQualifiedOvertime','info1098Vli']; -- 070
 counts text[] := array['incomeW2sCount','income1099RCount','incomeDisabilityCount','incomeSsaRrbCount','income1099GCount','income1099IntCount','income1099DivCount','income1099BCount','incomeW2GCount','income1099MiscCount','income1099NecCount','income1099KCount','deduction1098Count','incomeQualifiedOvertimeCount']; -- 070
 amounts text[] := array['incomeQcdAmount','incomeRefundAmount','incomeAlimonyAmount','incomeRentalExpenseAmount','incomeScheduleCExpensesAmount','expenseEducatorAmount','expenseAlimonyAmount','infoEstimatedPaymentsAmount','infoPriorRefundAppliedAmount'];
 vins text[] := array['infoVin'];
 years text[] := array['infoDisallowedYear'];
 reasons text[] := array['infoDisallowedReason'];
 notes text[] := array['incomeNotes','deductionNotes','expenseNotes','infoNotes'];
 k text;
 v jsonb;
 s text;
begin
 if p is null or jsonb_typeof(p)<>'object' then return false; end if;
 for k, v in select key, value from jsonb_each(p) loop
  if k=any(cells) then
   if jsonb_typeof(v)<>'string' or (v#>>'{}') not in ('yes','no','na') then return false; end if;
  elsif k=any(boxes) then
   if v<>'true'::jsonb then return false; end if;
  elsif k=any(counts) then
   if jsonb_typeof(v)<>'number' or (v#>>'{}')!~'^[0-9]{1,2}$' then return false; end if;
  elsif k=any(amounts) then
   if jsonb_typeof(v)<>'string' or (v#>>'{}')!~'^(0|[1-9][0-9]{0,5})(\.[0-9]{1,2})?$' then return false; end if;
  elsif k=any(vins) then
   if jsonb_typeof(v)<>'string' or (v#>>'{}')!~'^[A-Za-z0-9]{1,17}$' then return false; end if;
  elsif k=any(years) then
   if jsonb_typeof(v)<>'string' or (v#>>'{}')!~'^[0-9]{4}$' or (v#>>'{}')::int<2000 then return false; end if;
  elsif k=any(reasons) or k=any(notes) then
   if jsonb_typeof(v)<>'string' then return false; end if;
   s:=v#>>'{}';
   if s~'^[ \t\n\r\f\v]*$' or char_length(s)>(case when k=any(reasons) then 120 else 500 end) then return false; end if;
  else
   return false;
  end if;
 end loop;
 -- The four Yes/No pairs are never both ticked.
 if (p ? 'itemizedLastYearYes' and p ? 'itemizedLastYearNo')
  or (p ? 'capitalLossCarryoverYes' and p ? 'capitalLossCarryoverNo')
  or (p ? 'alimonyExcludedYes' and p ? 'alimonyExcludedNo')
  or (p ? 'alimonyAdjustmentYes' and p ? 'alimonyAdjustmentNo') then return false; end if;
 return true;
end $$;

-- The shaded keys of one tax year (design D6), the names src/shaded-fields.mjs
-- uses. Tax year 2025 (Rev. 10-2025), and any earlier or unknown year: the 106
-- keys of 039. From tax year 2026 (Rev. 10-2026): 103, without the 1099-MISC
-- box and count, Other income reported elsewhere, the energy-efficient home
-- improvement and vehicle credits and the VIN, and with Qualified overtime,
-- its count and 1098-VLI.
create or replace function vitally_private.shaded_keys(p_tax_year int) returns text[] -- 070
language sql immutable security definer set search_path='' as $$
 with y2025(k) as (select pg_catalog.unnest(array[
  'household1QualifyingChild','household1OwnSupport','household1LowIncome','household1SupportProvided','household1CostOfHome',
  'household2QualifyingChild','household2OwnSupport','household2LowIncome','household2SupportProvided','household2CostOfHome',
  'household3QualifyingChild','household3OwnSupport','household3LowIncome','household3SupportProvided','household3CostOfHome',
  'household4QualifyingChild','household4OwnSupport','household4LowIncome','household4SupportProvided','household4CostOfHome',
  'incomeW2s','incomeTips','income1099R','incomeQcd','incomeDisability','incomeSsaRrb','income1099G','incomeRefund',
  'itemizedLastYear','itemizedLastYearYes','itemizedLastYearNo','income1099Int','income1099Div','income1099B',
  'capitalLossCarryover','capitalLossCarryoverYes','capitalLossCarryoverNo','incomeAlimony','alimonyExcludedYes',
  'alimonyExcludedNo','incomeRental','incomeRentalExpense','incomeW2G','incomeScheduleC','income1099Misc','income1099Nec',
  'income1099K','incomeReportedElsewhere','incomeScheduleCExpenses','incomeOther','deduction1098','deductionStandard',
  'deductionItemized','expense1098E','expenseChildCare','expenseIra','expenseEducator','expenseAlimony',
  'alimonyAdjustmentYes','alimonyAdjustmentNo','infoScholarship','info1098T','infoEducationCredit','infoHomeSale',
  'infoHsaContributions','infoHsaDistributions','info1095A','infoEnergyImprovement','infoVehicleCredit','info1099C',
  'info1099A','infoDisasterRelief','infoDisallowed','infoLitcReferral','infoEstimatedPayments','infoPriorRefundApplied',
  'infoLastReturnAvailable',
  'incomeW2sCount','income1099RCount','incomeDisabilityCount','incomeSsaRrbCount','income1099GCount','income1099IntCount',
  'income1099DivCount','income1099BCount','incomeW2GCount','income1099MiscCount','income1099NecCount','income1099KCount',
  'deduction1098Count',
  'incomeQcdAmount','incomeRefundAmount','incomeAlimonyAmount','incomeRentalExpenseAmount','incomeScheduleCExpensesAmount',
  'expenseEducatorAmount','expenseAlimonyAmount','infoEstimatedPaymentsAmount','infoPriorRefundAppliedAmount',
  'infoVin','infoDisallowedYear','infoDisallowedReason',
  'incomeNotes','deductionNotes','expenseNotes','infoNotes']::text[]))
 select case when p_tax_year >= 2026
  then array(select k from y2025 where k <> all(array['income1099Misc','income1099MiscCount','incomeReportedElsewhere',
    'infoEnergyImprovement','infoVehicleCredit','infoVin']::text[]))
   || array['incomeQualifiedOvertime','incomeQualifiedOvertimeCount','info1098Vli']::text[]
  else array(select k from y2025) end
$$;

-- 10. ------------------------------------------------------------------------
-- act_save_preparer_fields: 068's, refusing a key the case's tax year doesn't
-- have (design D6).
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
 -- 070: only the keys of the case's tax year.
 if exists(select 1 from jsonb_object_keys(v_fields) k -- 070
   where k<>all(vitally_private.shaded_keys(vitally_private.case_tax_year(p_case)))) then -- 070
  raise sqlstate 'VT007' using message='VALIDATION'; -- 070
 end if; -- 070
 select coalesce(p_case.season,w.current_season) into v_season from public.workspaces w where w.id=p_case.workspace_id;
 if v_fields ? 'infoDisallowedYear' and (v_season is null or (v_fields->>'infoDisallowedYear')::int>=v_season) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 -- 050: the rows the household list shows now, at most the four the form has.
 v_hh:=vitally_private.household_rows(p_case.intake_version,p_case.answers,v_season-1);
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

revoke all on all functions in schema vitally_private from public,anon,authenticated,service_role;
