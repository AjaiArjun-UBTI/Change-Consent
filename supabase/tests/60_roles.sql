-- Two enforced roles.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  msg text; s uuid; t uuid; d uuid; p uuid;
begin
  assert (select role from public.profiles where id = dev) = 'data_owner', 'Arun is data_owner';
  assert (select count(*) from public.profiles where role = 'business_user') = 3, 'three business users';

  perform test.as_user(meera);
  msg := test.expect_fail('select public.save_draft(null, ''{"title":"x"}''::jsonb)');
  assert msg like '%Only data owners can propose changes%', msg;
  msg := test.expect_fail('select public.sync_metadata()');
  assert msg like '%Only data owners can sync metadata%', msg;
  msg := test.expect_fail('select public.set_guard_mode(''block'')');
  assert msg like '%Only data owners can change the database guard%', msg;

  -- business users can still register consumers and table-level dependencies
  s := public.register_asset('sql_script', 'Meera extract.sql', 'Local', '');
  select id into t from public.data_assets where type = 'table' and name = 'orders';
  d := public.register_dependency(s, null, null, '', t);
  assert d is not null, 'table dependency registered';

  -- data owner can do all three
  perform test.as_user(dev);
  perform public.sync_metadata();
  perform public.set_guard_mode('log');
  p := test.new_draft();
  assert p is not null, 'data owner can draft';

  -- business user can approve as a required approver
  perform public.submit_proposal(p);
  perform test.as_user(meera);
  perform public.decide_approval(p, 'approved');
  assert (select status from public.approval_requests where proposal_id = p and approver_id = meera) = 'approved', 'approved';
  raise notice 'role tests passed';
end $$;
