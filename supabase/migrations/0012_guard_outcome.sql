-- Ripple 0012: the guard checks the OUTCOME. A database change in the "sales" schema is allowed only if an Approved
-- (or Implemented) proposal explains it. Run once on top of 0001-0011.
-- (The round's brief called this 0010; 0009 and 0010 were already used by the seed fixes.)
--
-- How it works
--   * After each ALTER TABLE / ALTER TYPE / DROP TABLE the guard compares the catalog baseline
--     (asset_fields / field_values with is_present = true) with the live schema.
--   * Governed (observed) changes: a table, column or enum value that is gone, or a column whose data type differs.
--   * Additions (new column, new enum value) are never blocked; they are logged and table watchers are told.
--   * A proposal explains a change only if it is approved (and not past its implement-by date) or implemented, AND the
--     live schema matches its declared outcome (remove / rename / data type / rename value). Dropping a table is never explained.
--   * Unexplained: mode block raises an exception (statement rolls back); mode log allows, audits and notifies.
--   * Once the guard has reported or allowed an item, the catalog baseline (and the latest sync snapshot) is brought up to
--     date so the same item is never reported twice and later syncs do not re-raise it.

-- ---------------------------------------------------------------------------------------------------------------------
-- Observed differences between the catalog baseline and the live schema.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._guard_observe(p_tables text[]) returns table (
  kind text, tbl text, col text, val text, asset_id uuid, field_id uuid, value_id uuid, old_type text, new_type text)
language sql stable security definer set search_path = public, pg_temp as $$
  select * from (
    with lt as (
      select table_name::text as tbl from information_schema.tables where table_schema = 'sales' and table_type = 'BASE TABLE'),
    lc as (
      select c.table_name::text as tbl, c.column_name::text as col,
             (case when c.data_type = 'USER-DEFINED' then c.udt_name else c.data_type end)::text as dt,
             c.udt_name::text as udt, c.udt_schema::text as udt_schema
      from information_schema.columns c join lt on lt.tbl = c.table_name where c.table_schema = 'sales'),
    lv as (
      select lc.tbl, lc.col, e.enumlabel::text as val
      from lc join pg_namespace n on n.nspname = lc.udt_schema
      join pg_type ty on ty.typname = lc.udt and ty.typnamespace = n.oid and ty.typtype = 'e'
      join pg_enum e on e.enumtypid = ty.oid),
    ca as (
      select a.id, a.name::text as tbl from public.data_assets a
      where a.type = 'table' and a.schema_name = 'sales' and a.is_present),
    cf as (
      select f.id, f.name::text as col, f.data_type::text as data_type, ca.tbl, ca.id as asset_id
      from public.asset_fields f join ca on ca.id = f.asset_id where f.is_present),
    cv as (
      select v.id, v.value::text as val, cf.tbl, cf.col, cf.id as field_id, cf.asset_id
      from public.field_values v join cf on cf.id = v.field_id where v.is_present)
    select 'table_removed'::text as kind, ca.tbl, null::text as col, null::text as val, ca.id as asset_id,
           null::uuid as field_id, null::uuid as value_id, null::text as old_type, null::text as new_type
    from ca where not exists (select 1 from lt where lt.tbl = ca.tbl)
    union all
    select 'column_removed', cf.tbl, cf.col, null, cf.asset_id, cf.id, null, cf.data_type, null
    from cf where exists (select 1 from lt where lt.tbl = cf.tbl)
      and not exists (select 1 from lc where lc.tbl = cf.tbl and lc.col = cf.col)
    union all
    select 'type_changed', cf.tbl, cf.col, null, cf.asset_id, cf.id, null, cf.data_type, lc.dt
    from cf join lc on lc.tbl = cf.tbl and lc.col = cf.col where lc.dt <> cf.data_type
    union all
    select 'value_removed', cv.tbl, cv.col, cv.val, cv.asset_id, cv.field_id, cv.id, null, null
    from cv where exists (select 1 from lc where lc.tbl = cv.tbl and lc.col = cv.col)
      and not exists (select 1 from lv where lv.tbl = cv.tbl and lv.col = cv.col and lv.val = cv.val)
    union all
    select 'column_added', lc.tbl, lc.col, null, ca.id, null, null, null, lc.dt
    from lc join ca on ca.tbl = lc.tbl
    where not exists (select 1 from cf where cf.tbl = lc.tbl and cf.col = lc.col)
    union all
    select 'value_added', lv.tbl, lv.col, lv.val, cf.asset_id, cf.id, null, null, null
    from lv join cf on cf.tbl = lv.tbl and cf.col = lv.col
    where not exists (select 1 from cv where cv.tbl = lv.tbl and cv.col = lv.col and cv.val = lv.val)
  ) q
  where p_tables is null or q.tbl = any (p_tables) or q.kind = 'table_removed'
$$;

create or replace function public._guard_label(i jsonb) returns text language sql immutable as $$
  select case i->>'kind'
    when 'table_removed' then format('table sales.%s removed', i->>'tbl')
    when 'column_removed' then format('column sales.%s.%s removed', i->>'tbl', i->>'col')
    when 'type_changed' then format('column sales.%s.%s data type changed from %s to %s', i->>'tbl', i->>'col', i->>'old_type', i->>'new_type')
    when 'value_removed' then format('value sales.%s.%s = %s removed', i->>'tbl', i->>'col', i->>'val')
    when 'column_added' then format('column sales.%s.%s added', i->>'tbl', i->>'col')
    else format('value sales.%s.%s = %s added', i->>'tbl', i->>'col', i->>'val')
  end
$$;

-- The proposal (if any) that explains one observed removal or change.
create or replace function public._guard_explain(p_kind text, p_field uuid, p_value uuid, p_tbl text, p_col text, p_new_type text)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select pr.id
  from public.change_proposals pr
  where (pr.status = 'implemented'
         or (pr.status = 'approved' and (pr.proposed_implementation_date is null or current_date <= pr.proposed_implementation_date)))
    and case
      when p_kind = 'column_removed' then
        (pr.change_type = 'remove_field' and pr.target_field_id = p_field)
        or (pr.change_type = 'rename_field' and pr.target_field_id = p_field and exists (
              select 1 from information_schema.columns c
              where c.table_schema = 'sales' and c.table_name = p_tbl and c.column_name = pr.proposed_name))
      when p_kind = 'type_changed' then
        pr.change_type = 'change_data_type' and pr.target_field_id = p_field and pr.proposed_data_type = p_new_type
      when p_kind = 'value_removed' then
        pr.change_type = 'rename_value' and pr.target_value_id = p_value and exists (
          select 1 from information_schema.columns c
          join pg_namespace n on n.nspname = c.udt_schema
          join pg_type ty on ty.typname = c.udt_name and ty.typnamespace = n.oid and ty.typtype = 'e'
          join pg_enum e on e.enumtypid = ty.oid
          where c.table_schema = 'sales' and c.table_name = p_tbl and c.column_name = p_col and e.enumlabel = pr.proposed_name)
      else false
    end
  order by pr.status, pr.created_at limit 1
$$;

-- Brings the catalog baseline (and the latest sync snapshot) up to date for the given observed items.
create or replace function public._guard_apply(p_items jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  i jsonb; v_keys text[] := '{}'; v_prefixes text[] := '{}'; v_field uuid; v_enum boolean;
begin
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    case i->>'kind'
      when 'table_removed' then
        update public.data_assets set is_present = false where id = (i->>'asset_id')::uuid;
        update public.asset_fields set is_present = false where asset_id = (i->>'asset_id')::uuid;
        update public.field_values set is_present = false
          where field_id in (select id from public.asset_fields where asset_id = (i->>'asset_id')::uuid);
        v_keys := v_keys || ('sales.' || (i->>'tbl'));
        v_prefixes := v_prefixes || ('sales.' || (i->>'tbl') || '.');
      when 'column_removed' then
        update public.asset_fields set is_present = false where id = (i->>'field_id')::uuid;
        update public.field_values set is_present = false where field_id = (i->>'field_id')::uuid;
        v_keys := v_keys || ('sales.' || (i->>'tbl') || '.' || (i->>'col'));
        v_prefixes := v_prefixes || ('sales.' || (i->>'tbl') || '.' || (i->>'col') || '=');
      when 'type_changed' then
        v_enum := exists (select 1 from pg_type t where t.typname = i->>'new_type' and t.typtype = 'e');
        update public.asset_fields set data_type = i->>'new_type', is_enum = v_enum where id = (i->>'field_id')::uuid;
        if not v_enum then
          update public.field_values set is_present = false where field_id = (i->>'field_id')::uuid;
        end if;
      when 'value_removed' then
        update public.field_values set is_present = false where id = (i->>'value_id')::uuid;
        v_keys := v_keys || ('sales.' || (i->>'tbl') || '.' || (i->>'col') || '=' || (i->>'val'));
      when 'column_added' then
        v_enum := exists (select 1 from pg_type t where t.typname = i->>'new_type' and t.typtype = 'e');
        insert into public.asset_fields (asset_id, name, data_type, is_enum)
        values ((i->>'asset_id')::uuid, i->>'col', i->>'new_type', v_enum)
        on conflict (asset_id, name) do update set data_type = excluded.data_type, is_enum = excluded.is_enum, is_present = true
        returning id into v_field;
        insert into public.field_values (field_id, value)
        select v_field, e.enumlabel
        from information_schema.columns c
        join pg_namespace n on n.nspname = c.udt_schema
        join pg_type ty on ty.typname = c.udt_name and ty.typnamespace = n.oid and ty.typtype = 'e'
        join pg_enum e on e.enumtypid = ty.oid
        where c.table_schema = 'sales' and c.table_name = i->>'tbl' and c.column_name = i->>'col'
        on conflict (field_id, value) do update set is_present = true;
      when 'value_added' then
        insert into public.field_values (field_id, value) values ((i->>'field_id')::uuid, i->>'val')
        on conflict (field_id, value) do update set is_present = true;
      else null;
    end case;
  end loop;

  if coalesce(array_length(v_keys, 1), 0) + coalesce(array_length(v_prefixes, 1), 0) > 0 then
    update public.metadata_snapshots set snapshot = jsonb_build_object('objects', (
      select coalesce(jsonb_agg(o), '[]'::jsonb) from jsonb_array_elements(snapshot->'objects') o
      where not (o->>'key' = any (v_keys)
                 or exists (select 1 from unnest(v_prefixes) px where left(o->>'key', length(px)) = px))))
    where id = (select id from public.metadata_snapshots order by created_at desc limit 1);
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- The event trigger function.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._ddl_guard() returns event_trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mode text; v_bypass boolean := coalesce(current_setting('ripple.bypass', true), '') = 'on';
  r record; i jsonb; v_pid uuid; v_t text; v_owners uuid[]; v_pr public.change_proposals;
  v_tables text[] := '{}'; v_what text[] := '{}'; v_base text[] := '{}'; v_utables text[] := '{}';
  v_items jsonb := '[]'::jsonb; v_unexp jsonb := '[]'::jsonb; v_exp jsonb := '[]'::jsonb; v_add jsonb := '[]'::jsonb;
  v_labels text[];
begin
  select mode into v_mode from public.guard_settings;
  if coalesce(v_mode, 'off') = 'off' then return; end if;

  if tg_event = 'sql_drop' then
    for r in select object_type, object_identity from pg_event_trigger_dropped_objects() loop
      if r.object_type = 'table' and r.object_identity like 'sales.%' then
        v_tables := v_tables || split_part(r.object_identity, '.', 2);
        v_what := v_what || ('drop table ' || r.object_identity);
      end if;
    end loop;
  else
    for r in select command_tag, object_type, object_identity from pg_event_trigger_ddl_commands() loop
      if r.object_type in ('table', 'table column') and r.object_identity like 'sales.%' then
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

  -- Only tables with a catalog baseline can be checked; never block on the others.
  for v_t in select distinct unnest(v_tables) loop
    if exists (select 1 from public.data_assets a where a.type = 'table' and a.schema_name = 'sales' and a.name = v_t and a.is_present) then
      v_base := v_base || v_t;
    elsif not v_bypass then
      perform public._log(null, null, 'Guard has no baseline', jsonb_build_object('table', v_t,
        'note', format('guard has no baseline for sales.%s, run Sync', v_t)));
    end if;
  end loop;

  for r in select * from public._guard_observe(v_base) loop
    i := to_jsonb(r);
    i := i || jsonb_build_object('label', public._guard_label(i));
    v_items := v_items || jsonb_build_array(i);
    if r.kind in ('column_added', 'value_added') then
      -- the new name produced by an explained rename is not worth a separate event
      if not exists (
        select 1 from public.change_proposals p
        join public.asset_fields f on f.id = p.target_field_id
        join public.data_assets a on a.id = f.asset_id
        where p.status in ('approved', 'implemented') and a.name = r.tbl
          and ((r.kind = 'column_added' and p.change_type = 'rename_field' and p.proposed_name = r.col)
            or (r.kind = 'value_added' and p.change_type = 'rename_value' and f.name = r.col and p.proposed_name = r.val))) then
        v_add := v_add || jsonb_build_array(i);
      end if;
    else
      v_pid := public._guard_explain(r.kind, r.field_id, r.value_id, r.tbl, r.col, r.new_type);
      if v_pid is null then
        v_unexp := v_unexp || jsonb_build_array(i);
        v_utables := v_utables || r.tbl;
      else
        v_exp := v_exp || jsonb_build_array(i || jsonb_build_object('proposal_id', v_pid));
      end if;
    end if;
  end loop;

  select array_agg(distinct o) into v_owners from (
    select a.owner_id as o from public.data_assets a
    where a.schema_name = 'sales' and a.type = 'table' and a.name = any (case when v_bypass then v_tables else v_utables end)
    union
    select ca.owner_id
    from public.dependencies d
    join public.data_assets ca on ca.id = d.consumer_asset_id
    left join public.field_values v on v.id = d.target_value_id
    left join public.asset_fields f on f.id = coalesce(d.target_field_id, v.field_id)
    join public.data_assets ta on ta.id = coalesce(f.asset_id, d.target_asset_id)
    where ta.schema_name = 'sales' and ta.name = any (case when v_bypass then v_tables else v_utables end)
  ) s;

  -- Bypass: skip the check, but say so.
  if v_bypass then
    select array_agg(x->>'label') into v_labels from jsonb_array_elements(v_items) x;
    perform public._log(null, null, 'Guard bypassed', jsonb_build_object(
      'tables', (select array_agg(distinct t) from unnest(v_tables) t), 'statements', v_what,
      'items', coalesce(v_labels, '{}'::text[]), 'affected_owners', coalesce(v_owners, '{}'::uuid[]),
      'note', 'The guard bypass setting was on, so the statement was allowed without a check.'));
    insert into public.notifications (user_id, message)
    select o, 'Database guard bypassed for sales.' || array_to_string((select array_agg(distinct t) from unnest(v_tables) t), ', sales.')
      || ' (' || array_to_string(v_what, '; ') || ')'
    from unnest(coalesce(v_owners, '{}'::uuid[])) o;
    perform public._guard_apply(v_items);
    return;
  end if;

  if jsonb_array_length(v_unexp) > 0 then
    select array_agg(x->>'label') into v_labels from jsonb_array_elements(v_unexp) x;
    if v_mode = 'block' then
      raise exception 'Ripple guard: blocked. No Approved proposal explains: %. Raise a change in Ripple, get it approved, and make exactly that change.',
        array_to_string(v_labels, '; ');
    end if;
    perform public._log(null, null, 'Unapproved database change', jsonb_build_object(
      'tables', (select array_agg(distinct t) from unnest(v_utables) t), 'statements', v_what, 'items', v_labels,
      'affected_owners', coalesce(v_owners, '{}'::uuid[]),
      'note', 'Made directly in the database and not explained by any Approved proposal.'));
    insert into public.notifications (user_id, message)
    select o, 'Unapproved database change to sales.' || array_to_string((select array_agg(distinct t) from unnest(v_utables) t), ', sales.')
      || ': ' || array_to_string(v_labels, '; ')
    from unnest(coalesce(v_owners, '{}'::uuid[])) o;
  end if;

  -- Changes explained by a proposal: audit them on the proposal and tell the proposer.
  for v_pid in select distinct (x->>'proposal_id')::uuid from jsonb_array_elements(v_exp) x loop
    select * into v_pr from public.change_proposals where id = v_pid;
    select array_agg(x->>'label') into v_labels from jsonb_array_elements(v_exp) x where (x->>'proposal_id')::uuid = v_pid;
    perform public._log(v_pid, null, 'Change allowed under proposal', jsonb_build_object(
      'proposal_id', v_pid, 'title', v_pr.title, 'items', v_labels, 'statements', v_what));
    perform public._notify(v_pr.proposer_id, v_pid,
      'A change matching your proposal "' || v_pr.title || '" was made in the database. Mark it implemented?');
  end loop;

  -- Additions are never blocked: info event, and table watchers hear about them.
  for i in select * from jsonb_array_elements(v_add) loop
    perform public._log(null, null, case when i->>'kind' = 'column_added' then 'Column added' else 'Value added' end,
      jsonb_build_object('table', i->>'tbl', 'column', i->>'col', 'value', i->>'val', 'item', i->>'label'));
    insert into public.notifications (user_id, message)
    select distinct ca.owner_id, 'Added to a table you watch: ' || (i->>'label')
    from public.dependencies d join public.data_assets ca on ca.id = d.consumer_asset_id
    where d.target_asset_id = (i->>'asset_id')::uuid;
  end loop;

  perform public._guard_apply(v_items);
end $$;

-- Switching the guard on first brings the baseline up to date, so old changes cannot block a later, innocent statement.
create or replace function public.set_guard_mode(p_mode text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); r record;
begin
  perform public._require_role('data_owner', 'change the database guard');
  if p_mode not in ('off', 'log', 'block') then raise exception 'Invalid mode'; end if;
  if p_mode <> 'off' then
    perform public._guard_apply((select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public._guard_observe(null) o));
    for r in select t.table_name::text as tbl from information_schema.tables t
             where t.table_schema = 'sales' and t.table_type = 'BASE TABLE'
               and not exists (select 1 from public.data_assets a where a.type = 'table' and a.schema_name = 'sales'
                               and a.name = t.table_name and a.is_present) loop
      perform public._log(null, uid, 'Guard has no baseline', jsonb_build_object('table', r.tbl,
        'note', format('guard has no baseline for sales.%s, run Sync', r.tbl)));
    end loop;
  end if;
  update public.guard_settings set mode = p_mode where id;
  perform public._log(null, uid, 'Guard mode changed', jsonb_build_object('mode', p_mode));
end $$;

revoke execute on function public._guard_observe(text[]), public._guard_label(jsonb),
  public._guard_explain(text, uuid, uuid, text, text, text), public._guard_apply(jsonb) from public, anon, authenticated;
