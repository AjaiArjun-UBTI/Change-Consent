-- Ripple 0014: sign up. Every new Supabase Auth user gets a profile automatically, always as a business user.
-- A data owner can promote people with set_user_role(). Run once on top of 0001-0013.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- The role is never read from the sign-up metadata: users control that, so it cannot be trusted.
  insert into public.profiles (id, display_name, role_title, role)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), split_part(coalesce(new.email, 'user'), '@', 1)),
    coalesce(nullif(btrim(new.raw_user_meta_data->>'role_title'), ''), 'Team member'),
    'business_user')
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

do $$
begin
  drop trigger if exists ripple_on_auth_user_created on auth.users;
  create trigger ripple_on_auth_user_created after insert on auth.users
    for each row execute function public.handle_new_user();
exception when insufficient_privilege then
  raise notice 'Could not create the sign-up trigger on auth.users (needs elevated privileges). New users will have no profile.';
end $$;

-- Existing auth users without a profile (for example people who signed up before this migration) get one now.
insert into public.profiles (id, display_name, role_title, role)
select u.id, coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'), ''), split_part(coalesce(u.email, 'user'), '@', 1)),
       coalesce(nullif(btrim(u.raw_user_meta_data->>'role_title'), ''), 'Team member'), 'business_user'
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

-- The demo seed truncates profiles; keep everyone else who has signed up.
create or replace function public.seed_demo(p_dev uuid, p_sales uuid, p_finance uuid, p_ops uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._seed_demo_base(p_dev, p_sales, p_finance, p_ops);
  update public.profiles set role = case when id = p_dev then 'data_owner' else 'business_user' end
  where id in (p_dev, p_sales, p_finance, p_ops);
  insert into public.profiles (id, display_name, role_title, role)
  select u.id, coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'), ''), split_part(coalesce(u.email, 'user'), '@', 1)),
         coalesce(nullif(btrim(u.raw_user_meta_data->>'role_title'), ''), 'Team member'), 'business_user'
  from auth.users u
  where not exists (select 1 from public.profiles p where p.id = u.id);
end $$;

-- Data owners only: change someone's role.
create or replace function public.set_user_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_old text;
begin
  perform public._require_role('data_owner', 'change roles');
  if p_role not in ('data_owner', 'business_user') then raise exception 'Invalid role'; end if;
  select role into v_old from public.profiles where id = p_user;
  if not found then raise exception 'User not found'; end if;
  if v_old = p_role then return; end if;
  if v_old = 'data_owner' and p_role = 'business_user'
     and (select count(*) from public.profiles where role = 'data_owner') <= 1 then
    raise exception 'There must be at least one data owner';
  end if;
  update public.profiles set role = p_role where id = p_user;
  perform public._log(null, uid, 'Role changed', jsonb_build_object('user', public._name(p_user), 'from', v_old, 'to', p_role));
  perform public._notify(p_user, null, format('Your role is now %s.', case p_role when 'data_owner' then 'data owner' else 'business user' end));
end $$;
revoke execute on function public.set_user_role(uuid, text) from public, anon, authenticated;
grant execute on function public.set_user_role(uuid, text) to authenticated;
