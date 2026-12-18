-- Sign up: every new auth user gets a business-user profile; data owners can promote people.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  newbie uuid := gen_random_uuid(); sneaky uuid := gen_random_uuid(); plain uuid := gen_random_uuid(); msg text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (newbie, 'new.person@example.com', jsonb_build_object('display_name', 'New Person', 'role_title', 'Analyst')),
    (sneaky, 'sneaky@example.com', jsonb_build_object('display_name', 'Sneaky', 'role', 'data_owner')),
    (plain, 'plain.name@example.com', '{}'::jsonb);

  assert (select display_name from public.profiles where id = newbie) = 'New Person', 'name from metadata';
  assert (select role_title from public.profiles where id = newbie) = 'Analyst', 'title from metadata';
  assert (select role from public.profiles where id = newbie) = 'business_user', 'new accounts are business users';
  assert (select role from public.profiles where id = sneaky) = 'business_user', 'a role in the metadata is ignored';
  assert (select display_name from public.profiles where id = plain) = 'plain.name', 'falls back to the email name';

  -- only data owners promote
  perform test.as_user(meera);
  msg := test.expect_fail(format('select public.set_user_role(%L, ''data_owner'')', newbie));
  assert msg like '%Only data owners can change roles%', msg;

  perform test.as_user(dev);
  perform public.set_user_role(newbie, 'data_owner');
  assert (select role from public.profiles where id = newbie) = 'data_owner', 'promoted';
  assert exists (select 1 from public.audit_events where event_type = 'Role changed'), 'audited';
  assert exists (select 1 from public.notifications where user_id = newbie and message like 'Your role is now%'), 'told';

  -- the last data owner cannot be demoted
  perform public.set_user_role(newbie, 'business_user');
  msg := test.expect_fail(format('select public.set_user_role(%L, ''business_user'')', dev));
  assert msg like '%at least one data owner%', msg;

  -- re-seeding keeps people who signed up
  perform public.seed_demo(dev, meera, '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004');
  assert exists (select 1 from public.profiles where id = newbie), 'signed-up user keeps a profile after a re-seed';
  raise notice 'sign-up tests passed';
end $$;
