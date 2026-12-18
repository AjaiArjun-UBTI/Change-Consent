-- Ripple 0009: Supabase rejects UPDATE without WHERE (pg_safeupdate). Re-create the seed_demo wrapper from 0006 with a WHERE clause.
create or replace function public.seed_demo(p_dev uuid, p_sales uuid, p_finance uuid, p_ops uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._seed_demo_base(p_dev, p_sales, p_finance, p_ops);
  update public.profiles set role = case when id = p_dev then 'data_owner' else 'business_user' end
  where id in (p_dev, p_sales, p_finance, p_ops);
end $$;

-- Same issue in set_guard_mode (0006).
create or replace function public.set_guard_mode(p_mode text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid();
begin
  perform public._require_role('data_owner', 'change the database guard');
  if p_mode not in ('off', 'log', 'block') then raise exception 'Invalid mode'; end if;
  update public.guard_settings set mode = p_mode where id;
  perform public._log(null, uid, 'Guard mode changed', jsonb_build_object('mode', p_mode));
end $$;
