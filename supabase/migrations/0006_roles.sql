-- Ripple 0006: two enforced roles (data_owner, business_user). Run once on top of 0001-0005.

alter table public.profiles
  add column if not exists role text not null default 'business_user' check (role in ('data_owner', 'business_user'));

update public.profiles set role = 'data_owner' where display_name = 'Arun Kumar';

create or replace function public._role() returns text language sql stable security definer
set search_path = public, pg_temp as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public._require_role(p_role text, p_action text) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public._role() is distinct from p_role then
    raise exception 'Only % can %', case p_role when 'data_owner' then 'data owners' else 'business users' end, p_action;
  end if;
end $$;

revoke execute on function public._role(), public._require_role(text, text) from public, anon, authenticated;

-- seed_demo keeps its signature; the original (0003) becomes an internal helper and the new one assigns roles.
do $$
begin
  if not exists (select 1 from pg_proc where proname = '_seed_demo_base' and pronamespace = 'public'::regnamespace) then
    alter function public.seed_demo(uuid, uuid, uuid, uuid) rename to _seed_demo_base;
  end if;
end $$;
revoke execute on function public._seed_demo_base(uuid, uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.seed_demo(p_dev uuid, p_sales uuid, p_finance uuid, p_ops uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._seed_demo_base(p_dev, p_sales, p_finance, p_ops);
  update public.profiles set role = case when id = p_dev then 'data_owner' else 'business_user' end;
end $$;
revoke execute on function public.seed_demo(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.seed_demo(uuid, uuid, uuid, uuid) to service_role;

-- Data owners only: creating a draft.
create or replace function public.save_draft(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid();
  v_field uuid := nullif(p->>'target_field_id', '')::uuid;
  v_value uuid := nullif(p->>'target_value_id', '')::uuid;
  v_row public.change_proposals;
begin
  if v_value is not null and not exists (select 1 from public.field_values where id = v_value and field_id = v_field) then
    raise exception 'Target value does not belong to the target field';
  end if;

  if p_id is null then
    perform public._require_role('data_owner', 'propose changes');
    insert into public.change_proposals (title, target_field_id, target_value_id, change_type, current_definition,
      proposed_definition, reason, proposed_implementation_date, approval_deadline, implementation_notes, proposer_id)
    values (coalesce(p->>'title', ''), v_field, v_value, p->>'change_type',
      coalesce(p->>'current_definition', ''), coalesce(p->>'proposed_definition', ''), coalesce(p->>'reason', ''),
      nullif(p->>'proposed_implementation_date', '')::date, nullif(p->>'approval_deadline', '')::date,
      coalesce(p->>'implementation_notes', ''), uid)
    returning * into v_row;
    perform public._log(v_row.id, uid, 'Draft created', jsonb_build_object('title', v_row.title));
    return v_row.id;
  end if;

  select * into v_row from public.change_proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_row.proposer_id <> uid then raise exception 'Only the proposer can edit this draft'; end if;
  if v_row.status <> 'draft' then raise exception 'Only drafts can be edited (use revise for blocked proposals)'; end if;

  update public.change_proposals set
    title = coalesce(p->>'title', title),
    target_field_id = coalesce(v_field, target_field_id),
    target_value_id = case when p ? 'target_value_id' then v_value else target_value_id end,
    change_type = coalesce(p->>'change_type', change_type),
    current_definition = coalesce(p->>'current_definition', current_definition),
    proposed_definition = coalesce(p->>'proposed_definition', proposed_definition),
    reason = coalesce(p->>'reason', reason),
    proposed_implementation_date = case when p ? 'proposed_implementation_date'
      then nullif(p->>'proposed_implementation_date', '')::date else proposed_implementation_date end,
    approval_deadline = case when p ? 'approval_deadline'
      then nullif(p->>'approval_deadline', '')::date else approval_deadline end,
    implementation_notes = coalesce(p->>'implementation_notes', implementation_notes)
  where id = p_id;
  perform public._log(p_id, uid, 'Draft updated', '{}'::jsonb);
  return p_id;
end $$;

-- Data owners only: syncing metadata.
create or replace function public.sync_metadata() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid();
begin
  perform public._require_role('data_owner', 'sync metadata');
  return public._sync_metadata(uid);
end $$;

-- Data owners only: changing the database guard.
create or replace function public.set_guard_mode(p_mode text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid();
begin
  perform public._require_role('data_owner', 'change the database guard');
  if p_mode not in ('off', 'log', 'block') then raise exception 'Invalid mode'; end if;
  update public.guard_settings set mode = p_mode;
  perform public._log(null, uid, 'Guard mode changed', jsonb_build_object('mode', p_mode));
end $$;
