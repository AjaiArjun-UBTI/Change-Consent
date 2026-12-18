-- Ripple 0007: using the guard bypass is itself recorded. Run once on top of 0001-0006.
-- With ripple.bypass = 'on' a guarded statement still goes through, but it writes a "Guard bypassed"
-- audit event and notifies the table owners and watchers. Mode 'off' still ignores everything.

create or replace function public._ddl_guard() returns event_trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mode text; r record; v_tables text[] := '{}'; v_what text[] := '{}'; v_bad text[] := '{}'; v_t text; v_owners uuid[];
  v_bypass boolean := coalesce(current_setting('ripple.bypass', true), '') = 'on';
begin
  select mode into v_mode from public.guard_settings;
  if coalesce(v_mode, 'off') = 'off' then return; end if;

  if tg_event = 'sql_drop' then
    -- Dropped columns are covered by the ALTER TABLE hit in ddl_command_end; only whole tables are handled here.
    for r in select object_type, object_identity from pg_event_trigger_dropped_objects() loop
      if r.object_type = 'table' and r.object_identity like 'sales.%' then
        v_tables := v_tables || split_part(r.object_identity, '.', 2);
        v_what := v_what || ('drop table ' || r.object_identity);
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

  if coalesce(array_length(v_tables, 1), 0) = 0 then return; end if;

  if v_bypass then
    select array_agg(distinct t) into v_bad from unnest(v_tables) t;
  else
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

  if v_bypass then
    perform public._log(null, null, 'Guard bypassed', jsonb_build_object(
      'tables', v_bad, 'statements', v_what, 'affected_owners', coalesce(v_owners, '{}'::uuid[]),
      'note', 'The guard bypass setting was on, so the statement was allowed without a check.'));
    insert into public.notifications (user_id, message)
    select o, 'Database guard bypassed for sales.' || array_to_string(v_bad, ', sales.') || ' (' || array_to_string(v_what, '; ') || ')'
    from unnest(coalesce(v_owners, '{}'::uuid[])) o;
    return;
  end if;

  perform public._log(null, null, 'Unapproved database change', jsonb_build_object(
    'tables', v_bad, 'statements', v_what, 'affected_owners', coalesce(v_owners, '{}'::uuid[]),
    'note', 'Made directly in the database with no Approved proposal.'));
  insert into public.notifications (user_id, message)
  select o, 'Unapproved database change to sales.' || array_to_string(v_bad, ', sales.') || ' (' || array_to_string(v_what, '; ') || ')'
  from unnest(coalesce(v_owners, '{}'::uuid[])) o;
end $$;

-- ALTER TABLE ... DROP COLUMN fires both triggers; keep sql_drop for DROP TABLE only so it is recorded once.
do $$
begin
  drop event trigger if exists ripple_guard_drop;
  create event trigger ripple_guard_drop on sql_drop when tag in ('DROP TABLE')
    execute function public._ddl_guard();
exception when insufficient_privilege then
  raise notice 'Could not recreate the guard event trigger (needs elevated privileges).';
end $$;
