-- Ripple 0005: database DDL guard. Watches the "sales" schema for ALTER TABLE / ALTER TYPE / DROP TABLE
-- (including dropped columns and added/changed enum values) that no Approved proposal covers.
--   off   = ignore
--   log   = allow, but record an audit event and notify affected owners (default)
--   block = refuse the statement (the transaction is rolled back, so nothing is recorded; the error explains why)

create table if not exists public.guard_settings (
  id   boolean primary key default true check (id),
  mode text not null default 'log' check (mode in ('off', 'log', 'block'))
);
insert into public.guard_settings (id, mode) values (true, 'log') on conflict do nothing;
alter table public.guard_settings enable row level security;
drop policy if exists guard_settings_select on public.guard_settings;
create policy guard_settings_select on public.guard_settings for select to authenticated using (true);

create or replace function public._ddl_guard() returns event_trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mode text; r record; v_tables text[] := '{}'; v_what text[] := '{}'; v_bad text[] := '{}'; v_t text; v_owners uuid[];
begin
  select mode into v_mode from public.guard_settings;
  if coalesce(v_mode, 'off') = 'off' or coalesce(current_setting('ripple.bypass', true), '') = 'on' then return; end if;

  if tg_event = 'sql_drop' then
    for r in select object_type, object_identity from pg_event_trigger_dropped_objects() loop
      if r.object_type = 'table' and r.object_identity like 'sales.%' then
        v_tables := v_tables || split_part(r.object_identity, '.', 2);
        v_what := v_what || ('drop table ' || r.object_identity);
      elsif r.object_type = 'table column' and r.object_identity like 'sales.%' then
        v_tables := v_tables || split_part(r.object_identity, '.', 2);
        v_what := v_what || ('drop column ' || r.object_identity);
      end if;
    end loop;
  else
    for r in select command_tag, object_type, object_identity from pg_event_trigger_ddl_commands() loop
      if r.object_type = 'table' and r.object_identity like 'sales.%' then
        v_tables := v_tables || split_part(r.object_identity, '.', 2);
        v_what := v_what || (lower(r.command_tag) || ' ' || r.object_identity);
      elsif r.object_type = 'type' and r.object_identity like 'sales.%' then
        v_tables := v_tables || coalesce((select array_agg(distinct c.table_name::text) from information_schema.columns c
                                          where c.table_schema = 'sales' and c.udt_name = split_part(r.object_identity, '.', 2)), '{}');
        v_what := v_what || (lower(r.command_tag) || ' ' || r.object_identity);
      end if;
    end loop;
  end if;

  for v_t in select distinct unnest(v_tables) loop
    if not exists (
      select 1 from public.change_proposals pr
      join public.asset_fields f on f.id = pr.target_field_id
      join public.data_assets a on a.id = f.asset_id
      where pr.status = 'approved' and a.schema_name = 'sales' and a.name = v_t) then
      v_bad := v_bad || v_t;
    end if;
  end loop;
  if coalesce(array_length(v_bad, 1), 0) = 0 then return; end if;

  if v_mode = 'block' then
    raise exception 'Ripple guard: blocked a change to sales.% (%). No Approved proposal covers it. Raise and get approval for a change in Ripple first.',
      array_to_string(v_bad, ', sales.'), array_to_string(v_what, '; ');
  end if;

  select array_agg(distinct o) into v_owners from (
    select a.owner_id as o from public.data_assets a
    where a.schema_name = 'sales' and a.type = 'table' and a.name = any (v_bad)
    union
    select ca.owner_id
    from public.dependencies d
    join public.data_assets ca on ca.id = d.consumer_asset_id
    left join public.field_values v on v.id = d.target_value_id
    left join public.asset_fields f on f.id = coalesce(d.target_field_id, v.field_id)
    join public.data_assets ta on ta.id = coalesce(f.asset_id, d.target_asset_id)
    where ta.schema_name = 'sales' and ta.name = any (v_bad)
  ) s;

  perform public._log(null, null, 'Unapproved database change', jsonb_build_object(
    'tables', v_bad, 'statements', v_what, 'affected_owners', coalesce(v_owners, '{}'::uuid[]),
    'note', 'Made directly in the database with no Approved proposal.'));
  insert into public.notifications (user_id, message)
  select o, 'Unapproved database change to sales.' || array_to_string(v_bad, ', sales.') || ' (' || array_to_string(v_what, '; ') || ')'
  from unnest(coalesce(v_owners, '{}'::uuid[])) o;
end $$;

do $$
begin
  drop event trigger if exists ripple_guard_end;
  drop event trigger if exists ripple_guard_drop;
  create event trigger ripple_guard_end on ddl_command_end when tag in ('ALTER TABLE', 'ALTER TYPE')
    execute function public._ddl_guard();
  create event trigger ripple_guard_drop on sql_drop when tag in ('DROP TABLE', 'ALTER TABLE')
    execute function public._ddl_guard();
exception when insufficient_privilege then
  raise notice 'Could not create event triggers (needs elevated privileges). The guard is NOT active.';
end $$;

create or replace function public.set_guard_mode(p_mode text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid();
begin
  if p_mode not in ('off', 'log', 'block') then raise exception 'Invalid mode'; end if;
  if not exists (select 1 from public.data_assets where type = 'table' and owner_id = uid) then
    raise exception 'Only data owners can change the database guard';
  end if;
  update public.guard_settings set mode = p_mode;
  perform public._log(null, uid, 'Guard mode changed', jsonb_build_object('mode', p_mode));
end $$;

revoke execute on function public.set_guard_mode(text) from public, anon, authenticated;
grant execute on function public.set_guard_mode(text) to authenticated;
