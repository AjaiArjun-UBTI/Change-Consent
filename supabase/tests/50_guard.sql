-- DDL guard: log mode records, block mode refuses, bypass allows.
do $$
declare n int; msg text;
begin
  alter table sales.orders add column guard_probe int;
  select count(*) into n from public.audit_events where event_type = 'Unapproved database change';
  assert n = 1, format('got %s: %s', n, (select jsonb_agg(details) from public.audit_events where event_type = 'Unapproved database change'));
  assert exists (select 1 from public.notifications where message like 'Unapproved database change%'), 'owners notified';

  update public.guard_settings set mode = 'block';
  msg := test.expect_fail('alter table sales.orders drop column guard_probe');
  assert msg like '%Ripple guard%', format('block mode should refuse: %s', msg);
  msg := test.expect_fail('drop table sales.orders cascade');
  assert msg like '%Ripple guard%', format('drop should be refused: %s', msg);

  perform set_config('ripple.bypass', 'on', false);
  select count(*) into n from public.audit_events where event_type = 'Guard bypassed';
  alter table sales.orders drop column guard_probe;
  assert (select count(*) from public.audit_events where event_type = 'Guard bypassed') = n + 1, 'bypass is logged';
  assert (select details->'tables' from public.audit_events where event_type = 'Guard bypassed' order by id desc limit 1) ? 'orders',
    'bypass event lists the table';
  assert exists (select 1 from public.notifications where message like 'Database guard bypassed%'), 'owners told about the bypass';

  -- bypass on but nothing guarded touched: nothing recorded
  create table public.guard_unrelated (i int);
  alter table public.guard_unrelated add column j int;
  assert (select count(*) from public.audit_events where event_type = 'Guard bypassed') = n + 1, 'unguarded change not logged';
  drop table public.guard_unrelated;
  perform set_config('ripple.bypass', '', false);

  update public.guard_settings set mode = 'off';
  perform set_config('ripple.bypass', 'on', false);
  alter table sales.orders add column guard_probe2 int;
  assert (select count(*) from public.audit_events where event_type = 'Guard bypassed') = n + 1, 'off mode ignores the bypass';
  perform set_config('ripple.bypass', '', false);
  raise notice 'guard tests passed';
end $$;

