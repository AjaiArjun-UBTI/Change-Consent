-- Ripple 0013: register a consumer and everything it uses in one atomic call (the guided flow in the UI).
-- p_deps is an array of { "table": "orders", "field": "order_status" | null, "value": "Closed" | null }.
--   field and value null   -> the whole table
--   field set, value null  -> that column
--   field and value set    -> that one value
-- Both roles can call it. register_asset / register_dependency keep working on their own.
create or replace function public.register_consumer(p_name text, p_type text, p_source text, p_deps jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid; d jsonb; v_asset uuid; v_field uuid; v_value uuid; v_seen text[] := '{}'; v_key text;
begin
  perform public._uid();
  if jsonb_typeof(coalesce(p_deps, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_deps) = 0 then
    raise exception 'Pick at least one thing it uses';
  end if;

  v_id := public.register_asset(p_type, p_name, p_source, '');

  for d in select * from jsonb_array_elements(p_deps) loop
    select a.id into v_asset from public.data_assets a
    where a.type = 'table' and a.schema_name = 'sales' and a.name = d->>'table' and a.is_present;
    if v_asset is null then raise exception 'Unknown table "%"', d->>'table'; end if;

    v_key := concat_ws('.', d->>'table', nullif(d->>'field', ''), nullif(d->>'value', ''));
    if v_key = any (v_seen) then raise exception 'Duplicate target "%"', v_key; end if;
    v_seen := v_seen || v_key;

    if nullif(d->>'field', '') is null then
      if nullif(d->>'value', '') is not null then raise exception 'A value needs its column'; end if;
      perform public.register_dependency(v_id, null, null, '', v_asset);
      continue;
    end if;

    select f.id into v_field from public.asset_fields f where f.asset_id = v_asset and f.name = d->>'field' and f.is_present;
    if v_field is null then raise exception 'Unknown column "%.%"', d->>'table', d->>'field'; end if;

    if nullif(d->>'value', '') is null then
      perform public.register_dependency(v_id, v_field, null, '', null);
    else
      select v.id into v_value from public.field_values v where v.field_id = v_field and v.value = d->>'value' and v.is_present;
      if v_value is null then raise exception 'Unknown value "%" on %.%', d->>'value', d->>'table', d->>'field'; end if;
      perform public.register_dependency(v_id, null, v_value, '', null);
    end if;
  end loop;
  return v_id;
end $$;

revoke execute on function public.register_consumer(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.register_consumer(text, text, text, jsonb) to authenticated;
