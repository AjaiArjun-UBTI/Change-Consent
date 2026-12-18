-- The demo script, end to end, on a freshly seeded database (including the extra demo data).
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  karthik constant uuid := '00000000-0000-0000-0000-000000000003';
  divya constant uuid := '00000000-0000-0000-0000-000000000004';
  f uuid; v uuid; rq uuid; p uuid; st text;
begin
  perform public.seed_demo_extras(dev, meera, karthik, divya);
  select id into f from public.asset_fields where name = 'order_status';
  select id into v from public.field_values where field_id = f and value = 'Closed';

  -- 1. Meera registers "Monthly sales report" with the guided flow
  perform test.as_user(meera);
  perform public.register_consumer('Monthly sales report', 'report', '', jsonb_build_array(
    jsonb_build_object('table', 'orders', 'field', 'order_status', 'value', 'Closed')));
  -- 2. She files a request to rename Closed to Completed
  rq := public.create_change_request(f, v, 'rename_value', 'Rename Closed to Completed', '', 'Standardise terms', 'Completed', null);

  -- 3. Arun converts it with one click and submits
  perform test.as_user(dev);
  p := public.convert_change_request(rq);
  perform public.submit_proposal(p);
  assert (select count(*) from public.approval_requests where proposal_id = p) = 3, 'Meera, Karthik and Divya must approve';

  -- 4. one asks for time, Arun accepts, everyone approves
  perform test.as_user(karthik);
  perform public.decide_approval(p, 'time_requested', 'need more time', current_date + 9);
  perform test.as_user(divya);
  perform public.decide_approval(p, 'approved');
  perform test.as_user(meera);
  perform public.decide_approval(p, 'approved');
  perform test.as_user(dev);
  perform public.resolve_time_request(p, karthik, true);
  perform test.as_user(karthik);
  perform public.decide_approval(p, 'approved');
  select status into st from public.change_proposals where id = p;
  assert st = 'approved', 'approved: ' || st;

  -- 5. block mode: the wrong rename and an unrelated drop are refused
  perform test.as_user(dev);
  perform public.set_guard_mode('block');
  assert test.expect_fail('alter type sales.order_status rename value ''Closed'' to ''Other''') like '%Ripple guard%', 'Closed to Other refused';
  assert test.expect_fail('alter table sales.orders drop column discount_code') like '%Ripple guard%', 'another column refused';

  -- 6. the approved rename goes through and is audited
  alter type sales.order_status rename value 'Closed' to 'Completed';
  assert exists (select 1 from public.audit_events where event_type = 'Change allowed under proposal' and proposal_id = p), 'audited under proposal';

  -- 7. Arun marks it implemented
  perform public.mark_implemented(p);
  select status into st from public.change_proposals where id = p;
  assert st = 'implemented', 'implemented: ' || st;
  raise notice 'demo flow passed';
end $$;
