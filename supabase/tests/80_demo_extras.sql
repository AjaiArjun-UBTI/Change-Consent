-- Extra demo data must not change who approves the Closed -> Completed demo change.
do $$
declare n int; f uuid; v uuid;
begin
  perform public.seed_demo_extras('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004');
  assert (select count(*) from public.data_assets where type in ('sql_script', 'pipeline', 'application')) = 5, 'extra assets';
  assert (select count(*) from public.change_requests where status = 'open') = 3, 'open requests';
  assert (select count(*) from public.change_requests where status = 'declined') = 1, 'declined request';

  select id into f from public.asset_fields where name = 'order_status';
  select id into v from public.field_values where field_id = f and value = 'Closed';
  select count(distinct owner_id) into n from public.impact_for_target(f, v, 'rename_value');
  assert n = 3, format('Closed rename should still need the same 3 approvers, got %s', n);

  perform test.as_user('00000000-0000-0000-0000-000000000001');
  perform public.convert_change_request((select id from public.change_requests where title like 'Add a Cancelled%'));
  raise notice 'demo extras tests passed';
end $$;
