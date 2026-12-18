-- Change requests: business user asks, data owner converts or declines.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  f uuid; r1 uuid; r2 uuid; draft uuid; msg text; st text;
begin
  select id into f from public.asset_fields where name = 'order_status';

  perform test.as_user(dev);
  msg := test.expect_fail(format('select public.create_change_request(%L, null, ''modify_calculation'', ''x'', '''', ''y'')', f));
  assert msg like '%Only business users can request changes%', msg;

  perform test.as_user(meera);
  msg := test.expect_fail(format('select public.create_change_request(%L, null, ''modify_calculation'', ''x'', '''', '' '')', f));
  assert msg like '%reason is required%', msg;
  r1 := public.create_change_request(f, null, 'modify_calculation', 'Add a Cancelled value', 'Cancelled', 'We need to report cancelled orders');
  r2 := public.create_change_request(f, null, 'modify_calculation', 'Second', '', 'because');
  assert exists (select 1 from public.notifications where user_id = dev and message like '%Add a Cancelled value%'), 'owner notified';
  assert (select count(*) from public.change_requests) = 2, 'requester sees own requests';
  msg := test.expect_fail(format('select public.convert_change_request(%L)', r1));
  assert msg like '%Only data owners%', msg;

  perform test.as_user(dev);
  draft :=  public.convert_change_request(r1);
  select status into st from public.change_proposals where id = draft;
  assert st = 'draft', 'converted into a draft';
  assert (select proposer_id from public.change_proposals where id = draft) = dev, 'owner owns the draft';
  assert (select status from public.change_requests where id = r1) = 'converted', 'request marked converted';
  assert exists (select 1 from public.notifications where user_id = meera and proposal_id = draft), 'requester told';
  assert test.expect_fail(format('select public.convert_change_request(%L)', r1)) like '%already been handled%', 'no double convert';

  msg := test.expect_fail(format('select public.decline_change_request(%L, '''')', r2));
  assert msg like '%reason is required%', msg;
  perform public.decline_change_request(r2, 'Out of scope');
  assert (select status from public.change_requests where id = r2) = 'declined', 'declined';
  raise notice 'request tests passed';
end $$;
