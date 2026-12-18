-- register_consumer: one atomic call for the guided flow.
do $$
declare
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  cid uuid; n int; msg text;
begin
  perform test.as_user(meera);

  cid := public.register_consumer('Monthly sales report', 'report', 'https://example/report', jsonb_build_array(
    jsonb_build_object('table', 'orders', 'field', 'order_status', 'value', 'Closed'),
    jsonb_build_object('table', 'orders', 'field', 'amount', 'value', null),
    jsonb_build_object('table', 'orders', 'field', null, 'value', null)));
  assert (select owner_id from public.data_assets where id = cid) = meera, 'caller owns it';
  assert (select count(*) from public.dependencies where consumer_asset_id = cid) = 3, 'three dependencies';
  assert (select count(*) from public.dependencies where consumer_asset_id = cid and target_value_id is not null) = 1, 'one value-level';
  assert (select count(*) from public.dependencies where consumer_asset_id = cid and target_asset_id is not null) = 1, 'one table-level';

  -- atomic: a bad target rolls back the asset too
  select count(*) into n from public.data_assets;
  msg := test.expect_fail('select public.register_consumer(''Bad'', ''report'', '''', ''[{"table":"orders","field":"nope"}]''::jsonb)');
  assert msg like '%Unknown column%', msg;
  assert (select count(*) from public.data_assets) = n, 'nothing left behind after a failure';

  assert test.expect_fail('select public.register_consumer(''Dup'', ''report'', '''', ''[{"table":"orders","field":"amount"},{"table":"orders","field":"amount"}]''::jsonb)') like '%Duplicate%', 'duplicates rejected';
  assert test.expect_fail('select public.register_consumer(''Unknown table'', ''report'', '''', ''[{"table":"nope"}]''::jsonb)') like '%Unknown table%', 'unknown table';
  assert test.expect_fail('select public.register_consumer(''Unknown value'', ''report'', '''', ''[{"table":"orders","field":"order_status","value":"Nope"}]''::jsonb)') like '%Unknown value%', 'unknown value';
  assert test.expect_fail('select public.register_consumer(''Empty'', ''report'', '''', ''[]''::jsonb)') like '%at least one%', 'needs a target';
  assert test.expect_fail('select public.register_consumer(''Table type'', ''table'', '''', ''[{"table":"orders"}]''::jsonb)') is not null, 'cannot register a table';

  -- the data owner can use it too
  perform test.as_user('00000000-0000-0000-0000-000000000001');
  assert public.register_consumer('Arun script', 'sql_script', '', '[{"table":"orders"}]'::jsonb) is not null, 'data owner can register';
  raise notice 'register_consumer tests passed';
end $$;
