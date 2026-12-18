-- Table-level watchers and SQL-script consumers.
do $$
declare
  f uuid; t uuid; s uuid; n int; m text;
begin
  select id into f from public.asset_fields where name = 'amount';
  select asset_id into t from public.asset_fields where id = f;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);

  s := public.register_asset('sql_script', 'Weekly revenue.sql', 'Local', '');
  perform public.register_dependency(s, null, null, 'whole table', t);

  select count(*) into n from public.impact_for_target(f, null, 'remove_field');
  assert n = 1, format('table watcher on amount: %s', n);
  select match_type into m from public.impact_for_target(f, null, 'modify_calculation');
  assert m = 'table', 'match type should be table';

  assert test.expect_fail(format('select public.register_dependency(%L, null, null, '''', %L)', s, t)) like '%already registered%',
    'duplicate table watch should fail';
  raise notice 'table watch tests passed';
end $$;
