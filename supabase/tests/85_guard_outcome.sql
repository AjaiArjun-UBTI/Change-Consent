-- The guard checks the outcome: an approval covers only the change it described.
create function test.sdraft(p_type text, p_col text, p_val text default null, p_name text default null, p_dtype text default null)
returns uuid language plpgsql as $$
declare f uuid; v uuid;
begin
  select af.id into f from public.asset_fields af join public.data_assets a on a.id = af.asset_id
  where a.name = 'orders' and af.name = p_col;
  select id into v from public.field_values where field_id = f and value = p_val;
  perform test.as_user('00000000-0000-0000-0000-000000000001');
  return public.save_draft(null, jsonb_build_object(
    'title', p_type || ' ' || p_col, 'target_field_id', f, 'target_value_id', v, 'change_type', p_type,
    'current_definition', p_col, 'proposed_definition', coalesce(p_name, p_dtype, 'Removed'),
    'proposed_name', p_name, 'proposed_data_type', p_dtype, 'reason', 'test',
    'proposed_implementation_date', current_date + 14, 'approval_deadline', current_date + 7));
end $$;

do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  p uuid; p2 uuid; n int; msg text; s uuid; t uuid;
begin
  -- Baseline: extra columns added while the guard is off, then catalogued by Sync.
  update public.guard_settings set mode = 'off';
  alter table sales.orders add column ca int, add column cb int, add column cc int, add column cd int, add column ce int,
    add column cf int, add column cg int, add column cx int, add column cy int, add column cz int;
  perform test.as_user(dev);
  perform public.sync_metadata();

  ---------------------------------------------------------------- log mode: reported once, baseline kept current
  update public.guard_settings set mode = 'log';
  alter table sales.orders drop column discount_code;
  alter table sales.orders alter column amount set default 0;  -- unrelated statement afterwards
  assert (select count(*) from public.audit_events where event_type = 'Unapproved database change') = 1, 'reported once, not twice';
  perform public.sync_metadata();
  assert (select count(*) from public.audit_events where event_type = 'Unapproved change detected') = 0, 'sync does not raise it again';

  ---------------------------------------------------------------- switching to block after earlier changes
  update public.guard_settings set mode = 'off';
  alter table sales.orders drop column customer_name;        -- made while the guard was off
  perform public.set_guard_mode('block');
  alter table sales.orders alter column amount set default 1; -- innocent statement must not be blocked
  assert (select mode from public.guard_settings) = 'block', 'block mode on';

  ---------------------------------------------------------------- no proposal
  msg := test.expect_fail('alter table sales.orders drop column ca');
  assert msg like '%no Approved proposal%' or msg like '%No Approved proposal%', msg;
  assert msg like '%column sales.orders.ca removed%', msg;

  ---------------------------------------------------------------- remove_field: only the described column
  p := test.sdraft('remove_field', 'cb');
  perform public.submit_proposal(p);
  assert (select status from public.change_proposals where id = p) = 'approved', 'no dependents: auto-approved';
  alter table sales.orders drop column cb;
  assert exists (select 1 from public.audit_events where event_type = 'Change allowed under proposal' and proposal_id = p), 'audited under proposal';
  assert exists (select 1 from public.notifications where user_id = dev and proposal_id = p and message like 'A change matching your proposal%'), 'proposer told';
  assert test.expect_fail('alter table sales.orders drop column cc') like '%Ripple guard%', 'other column on same table blocked';

  ---------------------------------------------------------------- rename_field: old gone AND the proposed name exists
  p := test.sdraft('rename_field', 'cd', null, 'cd2');
  perform public.submit_proposal(p);
  assert test.expect_fail('alter table sales.orders drop column cd') like '%Ripple guard%', 'plain drop not explained by a rename';
  assert test.expect_fail('alter table sales.orders rename column cd to other_name') like '%Ripple guard%', 'rename to a different name blocked';
  alter table sales.orders rename column cd to cd2;
  assert (select count(*) from public.audit_events where event_type = 'Column added' and details->>'column' = 'cd2') = 0, 'explained rename adds no noise';

  ---------------------------------------------------------------- change_data_type
  p := test.sdraft('change_data_type', 'amount', null, null, 'bigint');
  perform public.submit_proposal(p);
  assert test.expect_fail('alter table sales.orders alter column cf type text') like '%Ripple guard%', 'type change without proposal blocked';
  assert test.expect_fail('alter table sales.orders alter column amount type text') like '%Ripple guard%', 'different type than approved blocked';
  alter table sales.orders alter column amount type bigint;
  assert (select data_type from public.asset_fields where name = 'amount') = 'bigint', 'baseline follows the allowed change';

  ---------------------------------------------------------------- rename_value
  p := test.new_draft();  -- Closed -> Completed
  perform public.submit_proposal(p);
  assert (select status from public.change_proposals where id = p) = 'pending_approval', 'pending until approved';
  assert test.expect_fail('alter type sales.order_status rename value ''Closed'' to ''Completed''') like '%Ripple guard%', 'pending explains nothing';
  perform test.approve_all(p);
  assert (select status from public.change_proposals where id = p) = 'approved', 'approved';
  assert test.expect_fail('alter type sales.order_status rename value ''Closed'' to ''Other''') like '%Ripple guard%', 'Closed to Other blocked';
  assert test.expect_fail('alter type sales.order_status rename value ''Open'' to ''Fresh''') like '%Ripple guard%', 'a different value blocked';
  alter type sales.order_status rename value 'Closed' to 'Completed';
  assert exists (select 1 from public.audit_events where event_type = 'Change allowed under proposal' and proposal_id = p), 'rename audited under proposal';

  ---------------------------------------------------------------- statuses and lapsed approvals explain nothing
  p := test.sdraft('remove_field', 'cg');
  perform public.submit_proposal(p);
  update public.change_proposals set approval_deadline = current_date - 2, proposed_implementation_date = current_date - 1 where id = p;
  assert test.expect_fail('alter table sales.orders drop column cg') like '%Ripple guard%', 'approved past implement-by explains nothing';
  update public.change_proposals set proposed_implementation_date = current_date + 5, approval_deadline = current_date where id = p;
  update public.change_proposals set status = 'expired' where id = p;
  assert test.expect_fail('alter table sales.orders drop column cg') like '%Ripple guard%', 'expired explains nothing';
  update public.change_proposals set status = 'blocked' where id = p;
  assert test.expect_fail('alter table sales.orders drop column cg') like '%Ripple guard%', 'blocked explains nothing';

  ---------------------------------------------------------------- implemented explains its own change only
  p := test.sdraft('remove_field', 'cx');
  perform public.submit_proposal(p);
  perform public.mark_implemented(p);
  assert (select status from public.change_proposals where id = p) = 'implemented', 'implemented';
  alter table sales.orders drop column cx;
  assert test.expect_fail('alter table sales.orders drop column cy') like '%Ripple guard%', 'implemented proposal explains nothing else';

  ---------------------------------------------------------------- tables
  assert test.expect_fail('drop table sales.orders cascade') like '%Ripple guard%', 'dropping a table is always blocked';
  assert test.expect_fail('alter table sales.orders rename to orders_old') like '%Ripple guard%', 'renaming a table is blocked';

  ---------------------------------------------------------------- additions are allowed, logged, and watchers hear about them
  perform test.as_user(meera);
  s := public.register_asset('sql_script', 'Meera watch.sql', 'Local', '');
  select id into t from public.data_assets where type = 'table' and name = 'orders';
  perform public.register_dependency(s, null, null, '', t);
  alter table sales.orders add column cn int;
  alter type sales.order_status add value 'Cancelled';
  assert exists (select 1 from public.audit_events where event_type = 'Column added' and details->>'column' = 'cn'), 'column addition logged';
  assert exists (select 1 from public.audit_events where event_type = 'Value added' and details->>'value' = 'Cancelled'), 'value addition logged';
  assert exists (select 1 from public.notifications where user_id = meera and message like 'Added to a table you watch%'), 'table watcher told';

  ---------------------------------------------------------------- bypass still logs and allows
  perform set_config('ripple.bypass', 'on', false);
  n := (select count(*) from public.audit_events where event_type = 'Guard bypassed');
  alter table sales.orders drop column cz;
  perform set_config('ripple.bypass', '', false);
  assert (select count(*) from public.audit_events where event_type = 'Guard bypassed') = n + 1, 'bypass logged';
  raise notice 'guard outcome tests passed';
end $$;
