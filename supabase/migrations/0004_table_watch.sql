-- Ripple 0004: table-level watching and more consumer types (SQL scripts, pipelines, applications).
-- Safe to run once on top of 0001-0003.

-- More consumer types besides reports and dashboards.
alter table public.data_assets drop constraint if exists data_assets_type_check;
alter table public.data_assets add constraint data_assets_type_check
  check (type in ('table', 'report', 'dashboard', 'sql_script', 'pipeline', 'application'));

-- A dependency can now target a whole table ("tell me about any change to it").
alter table public.dependencies
  add column if not exists target_asset_id uuid references public.data_assets (id) on delete cascade;
alter table public.dependencies drop constraint if exists dependency_exactly_one_target;
alter table public.dependencies add constraint dependency_exactly_one_target
  check (num_nonnulls(target_field_id, target_value_id, target_asset_id) = 1);
create unique index if not exists dependencies_asset_unique on public.dependencies (consumer_asset_id, target_asset_id)
  where target_asset_id is not null;

alter table public.change_impacts drop constraint if exists change_impacts_match_type_check;
alter table public.change_impacts add constraint change_impacts_match_type_check
  check (match_type in ('exact', 'broad', 'table'));

create or replace function public._table_label(p_asset uuid) returns text language sql stable as $$
  select concat_ws('.', schema_name, name) from public.data_assets where id = p_asset
$$;

-- Impact rule: a table-level dependency is impacted by ANY change to a field of that table.
create or replace function public.impact_for_target(p_field uuid, p_value uuid, p_type text)
returns table (dependency_id uuid, consumer_asset_id uuid, owner_id uuid, match_type text, target_label text)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.id,
         d.consumer_asset_id,
         a.owner_id,
         case when d.target_asset_id is not null then 'table'
              when d.target_value_id is not null then 'exact'
              else 'broad' end,
         case when d.target_asset_id is not null then public._table_label(d.target_asset_id)
              else public._target_label(coalesce(d.target_field_id, v.field_id), d.target_value_id) end
  from public.dependencies d
  join public.data_assets a on a.id = d.consumer_asset_id
  left join public.field_values v on v.id = d.target_value_id
  where d.target_field_id = p_field
     or d.target_asset_id = (select f.asset_id from public.asset_fields f where f.id = p_field)
     or (d.target_value_id is not null and (
           (p_value is not null and d.target_value_id = p_value)
        or (p_type in ('rename_field', 'remove_field', 'change_data_type') and v.field_id = p_field)))
$$;

create or replace function public.register_asset(p_type text, p_name text, p_source_name text, p_description text default '')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_id uuid;
begin
  if p_type not in ('report', 'dashboard', 'sql_script', 'pipeline', 'application') then
    raise exception 'Only reports, dashboards, SQL scripts, pipelines and applications can be registered manually';
  end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Name is required'; end if;
  insert into public.data_assets (type, name, source_name, owner_id, description)
  values (p_type, btrim(p_name), coalesce(nullif(btrim(p_source_name), ''), 'Unspecified'), uid, coalesce(p_description, ''))
  returning id into v_id;
  perform public._log(null, uid, 'Asset registered', jsonb_build_object('asset_id', v_id, 'type', p_type, 'name', p_name));
  return v_id;
end $$;

drop function if exists public.register_dependency(uuid, uuid, uuid, text);
create function public.register_dependency(p_consumer uuid, p_field uuid default null, p_value uuid default null,
  p_note text default '', p_asset uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_asset public.data_assets; v_id uuid; v_field uuid; v_label text;
begin
  if num_nonnulls(p_field, p_value, p_asset) <> 1 then raise exception 'Choose exactly one of a table, a field or a value'; end if;
  select * into v_asset from public.data_assets where id = p_consumer;
  if not found or v_asset.type = 'table' then raise exception 'Consumer must be a report, dashboard, SQL script, pipeline or application'; end if;
  if v_asset.owner_id <> uid then raise exception 'You can only register dependencies for assets you own'; end if;
  if p_asset is not null then
    if not exists (select 1 from public.data_assets where id = p_asset and type = 'table') then raise exception 'Target table not found'; end if;
    v_label := public._table_label(p_asset);
  else
    v_field := coalesce(p_field, (select field_id from public.field_values where id = p_value));
    if v_field is null then raise exception 'Target not found'; end if;
    v_label := public._target_label(v_field, p_value);
  end if;
  if exists (select 1 from public.dependencies where consumer_asset_id = p_consumer
             and target_field_id is not distinct from p_field and target_value_id is not distinct from p_value
             and target_asset_id is not distinct from p_asset) then
    raise exception 'This dependency is already registered';
  end if;
  insert into public.dependencies (consumer_asset_id, target_field_id, target_value_id, target_asset_id, note, registered_by)
  values (p_consumer, p_field, p_value, p_asset, coalesce(p_note, ''), uid) returning id into v_id;
  perform public._log(null, uid, 'Dependency registered', jsonb_build_object('dependency_id', v_id,
    'consumer', v_asset.name, 'target', v_label));
  return v_id;
end $$;

create or replace function public.delete_dependency(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_desc text;
begin
  select a.name || ' -> ' || case when d.target_asset_id is not null then public._table_label(d.target_asset_id)
         else public._target_label(coalesce(d.target_field_id, v.field_id), d.target_value_id) end into v_desc
  from public.dependencies d join public.data_assets a on a.id = d.consumer_asset_id
  left join public.field_values v on v.id = d.target_value_id
  where d.id = p_id and a.owner_id = uid;
  if v_desc is null then raise exception 'You can only remove dependencies of assets you own'; end if;
  delete from public.dependencies where id = p_id;
  perform public._log(null, uid, 'Dependency removed', jsonb_build_object('dependency_id', p_id, 'description', v_desc));
end $$;

-- Metadata sync: unchanged except that table-level watchers are notified of any removal in their table.
create or replace function public._sync_metadata(p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cur jsonb; v_prev jsonb; v_prev_at timestamptz;
  v_removed jsonb; v_unexplained jsonb; v_added int; v_owners jsonb;
  v_tables int; v_fields int; v_values int;
begin
  select coalesce(jsonb_agg(o order by o->>'key'), '[]'::jsonb) into v_cur from (
    select jsonb_build_object('kind', 'table', 'key', 'sales.' || t.table_name, 'table', t.table_name) as o
    from information_schema.tables t where t.table_schema = 'sales' and t.table_type = 'BASE TABLE'
    union all
    select jsonb_build_object('kind', 'field', 'key', 'sales.' || c.table_name || '.' || c.column_name,
      'table', c.table_name, 'field', c.column_name,
      'data_type', case when c.data_type = 'USER-DEFINED' then c.udt_name else c.data_type end,
      'is_enum', exists (select 1 from pg_type ty join pg_namespace n on n.oid = ty.typnamespace
                         where ty.typname = c.udt_name and n.nspname = c.udt_schema and ty.typtype = 'e'))
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'sales' and t.table_type = 'BASE TABLE'
    union all
    select jsonb_build_object('kind', 'value', 'key', 'sales.' || c.table_name || '.' || c.column_name || '=' || e.enumlabel,
      'table', c.table_name, 'field', c.column_name, 'value', e.enumlabel)
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    join pg_namespace n on n.nspname = c.udt_schema
    join pg_type ty on ty.typname = c.udt_name and ty.typnamespace = n.oid and ty.typtype = 'e'
    join pg_enum e on e.enumtypid = ty.oid
    where c.table_schema = 'sales' and t.table_type = 'BASE TABLE'
  ) s;

  select snapshot, created_at into v_prev, v_prev_at from public.metadata_snapshots order by created_at desc limit 1;

  select coalesce(jsonb_agg(p), '[]'::jsonb) into v_removed
  from jsonb_array_elements(coalesce(v_prev->'objects', '[]'::jsonb)) p
  where not exists (select 1 from jsonb_array_elements(v_cur) c where c->>'key' = p->>'key');

  select count(*) into v_added from jsonb_array_elements(v_cur) c
  where v_prev is not null and not exists (
    select 1 from jsonb_array_elements(v_prev->'objects') p where p->>'key' = c->>'key');

  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_unexplained from jsonb_array_elements(v_removed) r
  where not exists (
    select 1 from public.change_proposals pr
    join public.asset_fields f on f.id = pr.target_field_id
    join public.data_assets a on a.id = f.asset_id
    where a.schema_name = 'sales' and a.name = r->>'table'
      and (pr.status = 'approved'
           or (pr.status = 'implemented' and pr.implemented_at >= coalesce(v_prev_at, '-infinity'::timestamptz))));

  update public.data_assets set is_present = false where schema_name = 'sales' and type = 'table';
  update public.asset_fields f set is_present = false from public.data_assets a
    where a.id = f.asset_id and a.schema_name = 'sales';
  update public.field_values v set is_present = false from public.asset_fields f, public.data_assets a
    where f.id = v.field_id and a.id = f.asset_id and a.schema_name = 'sales';

  insert into public.data_assets (type, name, source_name, schema_name, owner_id, description)
  select 'table', c->>'table', 'Supabase Postgres', 'sales', p_actor, 'Extracted from the sales schema'
  from jsonb_array_elements(v_cur) c where c->>'kind' = 'table'
  on conflict (type, coalesce(schema_name, ''), name) do update set is_present = true;

  insert into public.asset_fields (asset_id, name, data_type, is_enum)
  select a.id, c->>'field', c->>'data_type', (c->>'is_enum')::boolean
  from jsonb_array_elements(v_cur) c
  join public.data_assets a on a.type = 'table' and a.schema_name = 'sales' and a.name = c->>'table'
  where c->>'kind' = 'field'
  on conflict (asset_id, name) do update set data_type = excluded.data_type, is_enum = excluded.is_enum, is_present = true;

  insert into public.field_values (field_id, value)
  select f.id, c->>'value'
  from jsonb_array_elements(v_cur) c
  join public.data_assets a on a.type = 'table' and a.schema_name = 'sales' and a.name = c->>'table'
  join public.asset_fields f on f.asset_id = a.id and f.name = c->>'field'
  where c->>'kind' = 'value'
  on conflict (field_id, value) do update set is_present = true;

  insert into public.metadata_snapshots (snapshot) values (jsonb_build_object('objects', v_cur));

  select count(*) filter (where c->>'kind' = 'table'), count(*) filter (where c->>'kind' = 'field'),
         count(*) filter (where c->>'kind' = 'value')
  into v_tables, v_fields, v_values from jsonb_array_elements(v_cur) c;

  perform public._log(null, p_actor, 'Metadata synced', jsonb_build_object('tables', v_tables, 'fields', v_fields,
    'values', v_values, 'added', v_added, 'removed', jsonb_array_length(v_removed)));

  if jsonb_array_length(v_unexplained) > 0 then
    select coalesce(jsonb_agg(jsonb_build_object('id', o.owner_id, 'name', public._name(o.owner_id))), '[]'::jsonb)
    into v_owners from (
      select a.owner_id from public.data_assets a
      where a.schema_name = 'sales' and a.type = 'table'
        and a.name in (select r->>'table' from jsonb_array_elements(v_unexplained) r)
      union
      select ca.owner_id
      from public.dependencies d
      join public.data_assets ca on ca.id = d.consumer_asset_id
      left join public.field_values v on v.id = d.target_value_id
      left join public.asset_fields f on f.id = coalesce(d.target_field_id, v.field_id)
      join public.data_assets ta on ta.id = coalesce(f.asset_id, d.target_asset_id)
      cross join jsonb_array_elements(v_unexplained) r
      where ta.schema_name = 'sales' and ta.name = r->>'table' and (
            r->>'kind' = 'table'
         or d.target_asset_id is not null
         or (r->>'kind' = 'field' and f.name = r->>'field')
         or (r->>'kind' = 'value' and f.name = r->>'field' and (d.target_field_id is not null or v.value = r->>'value')))
    ) o;

    perform public._log(null, p_actor, 'Unapproved change detected', jsonb_build_object(
      'removed', (select jsonb_agg(r->>'key') from jsonb_array_elements(v_unexplained) r),
      'affected_owners', v_owners,
      'note', 'No Approved or recently Implemented proposal explains this. A rename appears as one removal plus one addition.'));

    insert into public.notifications (user_id, message)
    select distinct (o->>'id')::uuid,
      'Unapproved change detected in the sales schema: ' ||
      (select string_agg(r->>'key', ', ') from jsonb_array_elements(v_unexplained) r)
    from jsonb_array_elements(v_owners) o;
  end if;

  return jsonb_build_object('tables', v_tables, 'fields', v_fields, 'values', v_values, 'added', v_added,
    'removed', v_removed, 'unapproved', v_unexplained);
end $$;

revoke execute on function public.register_dependency(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.register_dependency(uuid, uuid, uuid, text, uuid) to authenticated;
