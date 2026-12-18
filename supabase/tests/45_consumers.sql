-- Consumers and the main rules: script owners become approvers, sync notifies watchers,
-- deadlines never authorize, snapshots are immutable.
create function test.amount_draft() returns uuid language plpgsql as $$
declare f uuid;
begin
  select id into f from public.asset_fields where name = 'amount';
  perform test.as_user('00000000-0000-0000-0000-000000000001');
  return public.save_draft(null, jsonb_build_object(
    'title', 'Rename amount', 'target_field_id', f, 'change_type', 'rename_field',
    'current_definition', 'amount', 'proposed_definition', 'order_total', 'proposed_name', 'order_total', 'reason', 'Clearer name',
    'proposed_implementation_date', current_date + 14, 'approval_deadline', current_date + 7));
end $$;

do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  s uuid; t uuid; p uuid; st text; n int; n_imp int; n_req int;
begin
  select id into t from public.data_assets where type = 'table' and name = 'orders';

  -- Meera has no dependency on "amount" today
  perform test.as_user(meera);
  assert (select count(*) from public.impact_for_target(
    (select id from public.asset_fields where name = 'amount'), null, 'rename_field')) = 0, 'precondition: nobody depends on amount';

  ---------------------------------------------------------------- 1. a script owner becomes an approver
  s := public.register_asset('sql_script', 'Meera weekly.sql', 'Local', '');
  perform public.register_dependency(s, null, null, '', t);

  ---------------------------------------------------------------- 2. sync notifies table watchers (no approved proposal yet)
  update public.guard_settings set mode = 'off';  -- the guard would otherwise have reported the drop itself
  perform test.as_user(dev);
  perform public.sync_metadata();
  alter table sales.orders drop column discount_code;
  perform public.sync_metadata();
  assert exists (select 1 from public.notifications where user_id = meera and message like 'Unapproved change detected%'),
    'table watcher notified by sync';
  perform test.as_user(meera);

  ---------------------------------------------------------------- 1. a script owner becomes an approver
  p := test.amount_draft();
  perform public.submit_proposal(p);
  assert (select count(*) from public.approval_requests where proposal_id = p and approver_id = meera) = 1,
    'script owner has an approval request';
  assert exists (select 1 from public.notifications where user_id = meera and proposal_id = p), 'script owner notified';
  assert (select count(*) from public.approval_requests where proposal_id = p) = 1, 'only the script owner is asked';
  select status into st from public.change_proposals where id = p;
  assert st = 'pending_approval', 'on hold until they respond: ' || st;

  ---------------------------------------------------------------- 4. snapshot is immutable
  select count(*) into n_imp from public.change_impacts where proposal_id = p;
  select count(*) into n_req from public.approval_requests where proposal_id = p;
  perform test.as_user(meera);
  perform public.delete_dependency((select id from public.dependencies where consumer_asset_id = s));
  assert (select count(*) from public.change_impacts where proposal_id = p) = n_imp, 'impacts unchanged after dependency delete';
  assert (select count(*) from public.approval_requests where proposal_id = p) = n_req, 'approvers unchanged after dependency delete';
  assert (select count(*) from public.dependencies where consumer_asset_id = s) = 0, 'dependency really deleted';

  -- still not approved until they approve
  select status into st from public.change_proposals where id = p;
  assert st = 'pending_approval', 'still on hold';
  perform public.decide_approval(p, 'approved');
  select status into st from public.change_proposals where id = p;
  assert st = 'approved', 'approved only after the script owner approves: ' || st;

  ---------------------------------------------------------------- 3. a deadline never authorizes
  perform test.as_user(meera);
  perform public.register_dependency(s, null, null, '', t);
  p := test.amount_draft();
  perform public.submit_proposal(p);
  update public.change_proposals set approval_deadline = current_date - 1,
    proposed_implementation_date = current_date + 5 where id = p;
  perform public.expire_due_proposals();
  select status into st from public.change_proposals where id = p;
  assert st = 'expired', 'deadline passed with approval missing: ' || st;
  perform test.as_user(dev);
  assert test.expect_fail(format('select public.mark_implemented(%L)', p)) is not null, 'expired cannot be implemented';

  raise notice 'consumer tests passed';
end $$;
