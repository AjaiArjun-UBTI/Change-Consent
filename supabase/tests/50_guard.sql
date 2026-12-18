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
  alter table sales.orders drop column guard_probe;
  perform set_config('ripple.bypass', '', false);

  update public.guard_settings set mode = 'off';
  alter table sales.orders add column guard_probe2 int;
  raise notice 'guard tests passed';
end $$;

