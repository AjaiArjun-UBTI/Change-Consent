-- Metadata sync: unapproved-change detection. Expects a freshly seeded database.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  p uuid; n int; d jsonb;
begin
  -- these tests exercise Sync's own detection, so the guard must not have handled the change first
  update public.guard_settings set mode = 'off';
  perform test.as_user(dev);

  -- baseline: no change, nothing flagged
  perform public.sync_metadata();
  select count(*) into n from public.audit_events where event_type = 'Unapproved change detected';
  assert n = 0, 'clean sync raises nothing';

  -- rename done directly with no proposal -> detected, owners listed
  alter type sales.order_status rename value 'Closed' to 'Completed';
  perform public.sync_metadata();
  select details into d from public.audit_events where event_type = 'Unapproved change detected';
  assert d is not null, 'unapproved rename detected';
  assert d->'removed' ? 'sales.orders.order_status=Closed', 'lists the removed value';
  assert jsonb_array_length(d->'affected_owners') = 4, 'dev + 3 report owners affected: ' || d::text;
  -- catalog keeps the stale value (marked absent) so existing dependencies stay visible
  select count(*) into n from public.field_values where value = 'Closed' and not is_present;
  assert n = 1, 'removed value kept but flagged';
  select count(*) into n from public.field_values where value = 'Completed' and is_present;
  assert n = 1, 'new value discovered';

  alter type sales.order_status rename value 'Completed' to 'Closed';
  perform public.sync_metadata();
end $$;

-- Approved + implemented change must not raise the alarm.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  p uuid; n int; last_id bigint;
begin
  select coalesce(max(id), 0) into last_id from public.audit_events;
  p := test.new_draft();
  perform public.submit_proposal(p);
  perform test.approve_all(p);

  perform test.as_user(dev);
  alter type sales.order_status rename value 'Closed' to 'Completed';
  perform public.sync_metadata();           -- while Approved
  perform public.mark_implemented(p);
  perform public.sync_metadata();           -- after Implemented
  select count(*) into n from public.audit_events where event_type = 'Unapproved change detected' and id > last_id;
  assert n = 0, 'approved/implemented rename is not flagged';

  -- only dev (a table owner) can sync
  perform test.as_user('00000000-0000-0000-0000-000000000002');
  assert test.expect_fail('select public.sync_metadata()') like '%Only data owners%', 'non-owners cannot sync';
  raise notice 'sync tests passed';
end $$;
