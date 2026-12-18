-- Impact matching rules. Expects a freshly seeded database (runner reseeds before each file).
do $$
declare
  f uuid; v_closed uuid; v_open uuid; n int; n_exact int; n_broad int;
begin
  select id into f from public.asset_fields where name = 'order_status';
  select id into v_closed from public.field_values where field_id = f and value = 'Closed';
  select id into v_open from public.field_values where field_id = f and value = 'Open';

  -- rename Closed: value dep on Closed (exact) + 2 field-level deps (broad)
  select count(*), count(*) filter (where match_type = 'exact'), count(*) filter (where match_type = 'broad')
  into n, n_exact, n_broad from public.impact_for_target(f, v_closed, 'rename_value');
  assert n = 3 and n_exact = 1 and n_broad = 2, format('rename Closed: %s/%s/%s', n, n_exact, n_broad);

  -- rename Open: the Closed value-dependency is NOT impacted; only the 2 field-level ones
  select count(*), count(*) filter (where match_type = 'exact') into n, n_exact
  from public.impact_for_target(f, v_open, 'rename_value');
  assert n = 2 and n_exact = 0, format('rename Open: %s/%s', n, n_exact);

  -- removing / retyping / renaming the field hits value-level deps too
  declare t text; begin
    foreach t in array array['remove_field', 'change_data_type', 'rename_field'] loop
      select count(*), count(*) filter (where match_type = 'exact') into n, n_exact
      from public.impact_for_target(f, null, t);
      assert n = 3 and n_exact = 1, format('%s: %s/%s', t, n, n_exact);
    end loop;
  end;

  -- modifying a calculation on the field with no value target touches field-level deps only
  select count(*) into n from public.impact_for_target(f, null, 'modify_calculation');
  assert n = 2, format('modify_calculation field: %s', n);
  select count(*) into n from public.impact_for_target(f, v_closed, 'modify_calculation');
  assert n = 3, format('modify_calculation Closed: %s', n);

  -- unrelated field: nothing
  select count(*) into n from public.impact_for_target(
    (select id from public.asset_fields where name = 'amount'), null, 'remove_field');
  assert n = 0, 'amount should have no dependents';

  -- dependency must target exactly one of field / value
  assert test.expect_fail(format(
    'insert into public.dependencies (consumer_asset_id, target_field_id, target_value_id, registered_by)
     select consumer_asset_id, %L, %L, registered_by from public.dependencies limit 1', f, v_closed)) like '%dependency_exactly_one_target%',
    'both targets should violate the check constraint';
  raise notice 'impact tests passed';
end $$;
