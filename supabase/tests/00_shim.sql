-- Minimal stand-in for the Supabase pieces the migrations rely on (auth schema, roles).
-- Used ONLY by scripts/test-sql.mjs against an in-memory Postgres. Never run this on Supabase.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;

create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth, public to anon, authenticated, service_role;

create schema test;
grant usage on schema test to authenticated, anon;

create function test.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false)
$$;

create function test.expect_fail(q text) returns text language plpgsql as $$
begin
  execute q;
  raise exception 'EXPECTED FAILURE BUT SUCCEEDED: %', q;
exception when others then
  if sqlerrm like 'EXPECTED FAILURE BUT SUCCEEDED%' then raise; end if;
  return sqlerrm;
end $$;
grant execute on function test.expect_fail(text), test.as_user(uuid) to authenticated, anon;

create function test.approve_all(p_id uuid) returns void language plpgsql as $$
declare r record;
begin
  for r in select approver_id from public.approval_requests where proposal_id = p_id loop
    perform test.as_user(r.approver_id);
    perform public.decide_approval(p_id, 'approved');
  end loop;
end $$;

-- Creates a draft "rename Closed to Completed" owned by the developer.
create function test.new_draft(p_type text default 'rename_value') returns uuid language plpgsql as $$
declare f uuid; v uuid;
begin
  select id into f from public.asset_fields where name = 'order_status';
  select id into v from public.field_values where field_id = f and value = 'Closed';
  perform test.as_user('00000000-0000-0000-0000-000000000001');
  return public.save_draft(null, jsonb_build_object(
    'title', 'Rename Closed to Completed', 'target_field_id', f,
    'target_value_id', case when p_type in ('rename_value', 'modify_calculation') then v end,
    'change_type', p_type, 'current_definition', 'Closed', 'proposed_definition', 'Completed',
    'proposed_name', case when p_type = 'rename_value' then 'Completed' when p_type = 'rename_field' then 'order_state' end,
    'proposed_data_type', case when p_type = 'change_data_type' then 'text' end,
    'reason', 'Standardize order lifecycle terminology',
    'proposed_implementation_date', current_date + 14, 'approval_deadline', current_date + 7));
end $$;
