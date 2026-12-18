-- Ripple: business rules. Every write path is a SECURITY DEFINER function that checks auth.uid().

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable by clients)
-- ---------------------------------------------------------------------------
create function public._uid() returns uuid language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Not authenticated'; end if;
  return u;
end $$;

create function public._name(p_user uuid) returns text language sql stable as $$
  select coalesce((select display_name from public.profiles where id = p_user), 'Unknown user')
$$;

create function public._log(p_proposal uuid, p_actor uuid, p_type text, p_details jsonb default '{}'::jsonb)
returns void language sql as $$
  insert into public.audit_events (proposal_id, actor_id, event_type, details)
  values (p_proposal, p_actor, p_type, coalesce(p_details, '{}'::jsonb))
$$;

create function public._notify(p_user uuid, p_proposal uuid, p_message text)
returns void language sql as $$
  insert into public.notifications (user_id, proposal_id, message) values (p_user, p_proposal, p_message)
$$;

create function public._target_label(p_field uuid, p_value uuid) returns text language sql stable as $$
  select concat_ws('.', a.schema_name, a.name, f.name) || coalesce(' = ' || v.value, '')
  from public.asset_fields f
  join public.data_assets a on a.id = f.asset_id
  left join public.field_values v on v.id = p_value
  where f.id = p_field
$$;

create function public._set_status(p_id uuid, p_to text, p_actor uuid, p_why text)
returns void language plpgsql as $$
declare v_from text;
begin
  select status into v_from from public.change_proposals where id = p_id;
  update public.change_proposals set status = p_to where id = p_id;
  perform public._log(p_id, p_actor, 'Status changed', jsonb_build_object('from', v_from, 'to', p_to, 'why', p_why));
end $$;

-- ---------------------------------------------------------------------------
-- Impact rule (deterministic). Based ONLY on registered dependencies.
-- ---------------------------------------------------------------------------
create function public.impact_for_target(p_field uuid, p_value uuid, p_type text)
returns table (dependency_id uuid, consumer_asset_id uuid, owner_id uuid, match_type text, target_label text)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.id,
         d.consumer_asset_id,
         a.owner_id,
         case when d.target_value_id is not null then 'exact' else 'broad' end,
         public._target_label(coalesce(d.target_field_id, v.field_id), d.target_value_id)
  from public.dependencies d
  join public.data_assets a on a.id = d.consumer_asset_id
  left join public.field_values v on v.id = d.target_value_id
  where d.target_field_id = p_field
     or (d.target_value_id is not null and (
           (p_value is not null and d.target_value_id = p_value)
        or (p_type in ('rename_field', 'remove_field', 'change_data_type') and v.field_id = p_field)))
$$;

-- ---------------------------------------------------------------------------
-- State machine core
-- ---------------------------------------------------------------------------
-- Pending <-> Blocked <-> Approved evaluation. Blocked never jumps straight to Approved.
create function public._reevaluate(p_id uuid, p_actor uuid) returns void language plpgsql as $$
declare
  v_status text;
  v_title text;
  v_proposer uuid;
  n_obj int;
  n_open int;
  r record;
begin
  select status, title, proposer_id into v_status, v_title, v_proposer
  from public.change_proposals where id = p_id;
  if v_status not in ('pending_approval', 'blocked') then return; end if;

  select count(*) filter (where status = 'objected'), count(*) filter (where status <> 'approved')
  into n_obj, n_open from public.approval_requests where proposal_id = p_id;

  if v_status = 'pending_approval' and n_obj > 0 then
    perform public._set_status(p_id, 'blocked', p_actor, 'An approver objected');
    perform public._notify(v_proposer, p_id, format('"%s" is blocked: an approver objected.', v_title));
    return;
  end if;

  if v_status = 'blocked' then
    if n_obj > 0 then return; end if;
    perform public._set_status(p_id, 'pending_approval', p_actor, 'No objections remain');
    v_status := 'pending_approval';
  end if;

  if v_status = 'pending_approval' and n_open = 0 then
    perform public._set_status(p_id, 'approved', p_actor,
      case when exists (select 1 from public.approval_requests where proposal_id = p_id)
           then 'All approvals received' else 'No registered stakeholders required approval' end);
    perform public._notify(v_proposer, p_id, format('"%s" is approved. You may now implement it.', v_title));
    for r in select approver_id from public.approval_requests where proposal_id = p_id loop
      perform public._notify(r.approver_id, p_id, format('"%s" has been approved by all stakeholders.', v_title));
    end loop;
  end if;
end $$;

-- Lazy expiry: callable function, also invoked whenever proposals are read by the app.
create function public.expire_due_proposals() returns int language plpgsql security definer
set search_path = public, pg_temp as $$
declare r record; o record; n int := 0;
begin
  for r in
    select p.id, p.title, p.proposer_id from public.change_proposals p
    where p.status = 'pending_approval' and p.approval_deadline < current_date
      and exists (select 1 from public.approval_requests a where a.proposal_id = p.id and a.status <> 'approved')
    for update
  loop
    perform public._set_status(r.id, 'expired', null, 'Approval deadline passed with approvals missing');
    perform public._notify(r.proposer_id, r.id, format('"%s" expired: the approval deadline passed.', r.title));
    for o in select approver_id from public.approval_requests where proposal_id = r.id and status <> 'approved' loop
      perform public._notify(o.approver_id, r.id, format('"%s" expired before you approved.', r.title));
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;

create function public._check_ready(p public.change_proposals) returns void language plpgsql as $$
begin
  if btrim(p.title) = '' then raise exception 'Title is required'; end if;
  if btrim(p.current_definition) = '' then raise exception 'Current definition is required'; end if;
  if btrim(p.proposed_definition) = '' then raise exception 'Proposed definition is required'; end if;
  if btrim(p.reason) = '' then raise exception 'Reason is required'; end if;
  if p.approval_deadline is null or p.proposed_implementation_date is null then
    raise exception 'Approval deadline and implementation date are required';
  end if;
  if p.approval_deadline < current_date then raise exception 'Approval deadline cannot be in the past'; end if;
  if p.approval_deadline > p.proposed_implementation_date then
    raise exception 'Approval deadline must be on or before the implementation date';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Proposal lifecycle
-- ---------------------------------------------------------------------------
create function public.save_draft(p_id uuid, p jsonb) returns uuid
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

create function public.submit_proposal(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid();
  v_p public.change_proposals;
  v_impacts int; v_approvers int;
  r record;
begin
  select * into v_p from public.change_proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_p.proposer_id <> uid then raise exception 'Only the proposer can submit'; end if;
  if v_p.status <> 'draft' then raise exception 'Only drafts can be submitted'; end if;
  perform public._check_ready(v_p);

  insert into public.change_impacts (proposal_id, dependency_id, consumer_asset_id, owner_id, match_type, target_label)
  select p_id, i.dependency_id, i.consumer_asset_id, i.owner_id, i.match_type, i.target_label
  from public.impact_for_target(v_p.target_field_id, v_p.target_value_id, v_p.change_type) i;
  get diagnostics v_impacts = row_count;

  insert into public.approval_requests (proposal_id, approver_id)
  select distinct p_id, owner_id from public.change_impacts where proposal_id = p_id and owner_id <> uid;
  get diagnostics v_approvers = row_count;

  update public.change_proposals set status = 'pending_approval', submitted_at = now() where id = p_id;
  perform public._log(p_id, uid, 'Proposal submitted', jsonb_build_object(
    'impacted_dependencies', v_impacts, 'required_approvers', v_approvers,
    'coverage_note', 'Impact is based only on registered dependencies; unregistered consumers cannot be detected.'));

  for r in
    select i.owner_id, string_agg(distinct a.name, ', ') as assets
    from public.change_impacts i join public.data_assets a on a.id = i.consumer_asset_id
    where i.proposal_id = p_id and i.owner_id <> uid group by i.owner_id
  loop
    perform public._notify(r.owner_id, p_id, format('%s proposes "%s". Affects: %s. Please respond by %s.',
      public._name(uid), v_p.title, r.assets, v_p.approval_deadline));
  end loop;

  perform public._reevaluate(p_id, uid);
end $$;

create function public.decide_approval(p_proposal_id uuid, p_decision text, p_reason text default null,
  p_suggested_deadline date default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid();
  v_p public.change_proposals;
  v_req public.approval_requests;
begin
  if p_decision not in ('approved', 'objected', 'time_requested') then
    raise exception 'Invalid decision %', p_decision;
  end if;
  select * into v_p from public.change_proposals where id = p_proposal_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  select * into v_req from public.approval_requests
  where proposal_id = p_proposal_id and approver_id = uid for update;
  if not found then raise exception 'You are not a required approver for this proposal'; end if;
  if v_p.status not in ('pending_approval', 'blocked') then
    raise exception 'Decisions are only accepted while the proposal is pending or blocked (status: %)', v_p.status;
  end if;
  if v_p.status = 'pending_approval' and v_p.  approval_deadline < current_date
     and exists (select 1 from public.approval_requests where proposal_id = p_proposal_id and status <> 'approved') then
    raise exception 'The approval deadline has passed; the proposal is expiring';
  end if;
  if p_decision in ('objected', 'time_requested') and coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required';
  end if;
  if p_decision = 'time_requested' and (p_suggested_deadline is null or p_suggested_deadline < current_date) then
    raise exception 'A suggested date (today or later) is required';
  end if;

  update public.approval_requests set status = p_decision,
    reason = case when p_decision = 'approved' then nullif(btrim(coalesce(p_reason, '')), '') else btrim(p_reason) end,
    suggested_deadline = case when p_decision = 'time_requested' then p_suggested_deadline end,
    decided_at = now()
  where id = v_req.id;

  perform public._log(p_proposal_id, uid, 'Approval decision', jsonb_build_object(
    'from', v_req.status, 'to', p_decision, 'reason', p_reason, 'suggested_deadline', p_suggested_deadline));
  perform public._notify(v_p.proposer_id, p_proposal_id, format('%s %s on "%s"%s.', public._name(uid),
    case p_decision when 'approved' then 'approved' when 'objected' then 'objected'
      else 'requested more time' end, v_p.title,
    case when p_reason is null or btrim(p_reason) = '' then '' else ': ' || btrim(p_reason) end));
  perform public._reevaluate(p_proposal_id, uid);
end $$;

-- Proposer accepts or declines a time request. Either way the approver's request goes back to pending.
create function public.resolve_time_request(p_proposal_id uuid, p_approver_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid();
  v_p public.change_proposals;
  v_req public.approval_requests;
  v_deadline date; v_impl date;
begin
  select * into v_p from public.change_proposals where id = p_proposal_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_p.proposer_id <> uid then raise exception 'Only the proposer can resolve a time request'; end if;
  if v_p.status not in ('pending_approval', 'blocked') then
    raise exception 'Time requests can only be resolved while pending or blocked';
  end if;
  select * into v_req from public.approval_requests
  where proposal_id = p_proposal_id and approver_id = p_approver_id for update;
  if not found or v_req.status <> 'time_requested' then raise exception 'No open time request from this approver'; end if;

  if p_accept then
    v_deadline := greatest(v_p.approval_deadline, v_req.suggested_deadline);
    v_impl := greatest(v_p.proposed_implementation_date, v_deadline);
    update public.change_proposals set approval_deadline = v_deadline, proposed_implementation_date = v_impl
    where id = p_proposal_id;
  end if;

  update public.approval_requests set status = 'pending', reason = null, suggested_deadline = null, decided_at = null
  where id = v_req.id;

  perform public._log(p_proposal_id, uid, 'Time request resolved', jsonb_build_object(
    'approver_id', p_approver_id, 'accepted', p_accept, 'suggested_deadline', v_req.suggested_deadline,
    'new_deadline', v_deadline, 'new_implementation_date', v_impl));
  perform public._notify(p_approver_id, p_proposal_id, format('%s %s your time request on "%s". Please approve or object.',
    public._name(uid), case when p_accept then 'accepted' else 'declined' end, v_p.title));
  perform public._reevaluate(p_proposal_id, uid);
end $$;

-- Blocked -> Pending: proposer revises. Version +1, all decisions reset, everyone notified.
create function public.revise_proposal(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid();
  v_p public.change_proposals;
  v_new public.change_proposals;
  r record;
begin
  select * into v_p from public.change_proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_p.proposer_id <> uid then raise exception 'Only the proposer can revise'; end if;
  if v_p.status <> 'blocked' then raise exception 'Only blocked proposals can be revised'; end if;

  update public.change_proposals set
    title = coalesce(p->>'title', title),
    current_definition = coalesce(p->>'current_definition', current_definition),
    proposed_definition = coalesce(p->>'proposed_definition', proposed_definition),
    reason = coalesce(p->>'reason', reason),
    proposed_implementation_date = coalesce(nullif(p->>'proposed_implementation_date', '')::date, proposed_implementation_date),
    approval_deadline = coalesce(nullif(p->>'approval_deadline', '')::date, approval_deadline),
    implementation_notes = coalesce(p->>'implementation_notes', implementation_notes),
    version = version + 1
  where id = p_id returning * into v_new;
  perform public._check_ready(v_new);

  update public.approval_requests set status = 'pending', reason = null, suggested_deadline = null, decided_at = null
  where proposal_id = p_id;

  perform public._log(p_id, uid, 'Proposal revised', jsonb_build_object('version', v_new.version,
    'previous', jsonb_build_object('title', v_p.title, 'current_definition', v_p.current_definition,
      'proposed_definition', v_p.proposed_definition, 'reason', v_p.reason,
      'approval_deadline', v_p.approval_deadline, 'implementation_date', v_p.proposed_implementation_date)));
  perform public._set_status(p_id, 'pending_approval', uid, 'Proposal revised; all decisions reset');
  for r in select approver_id from public.approval_requests where proposal_id = p_id loop
    perform public._notify(r.approver_id, p_id, format('"%s" was revised (v%s). Please review again.', v_new.title, v_new.version));
  end loop;
  perform public._reevaluate(p_id, uid);
end $$;

create function public.extend_deadline(p_id uuid, p_deadline date, p_implementation_date date default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid();
  v_p public.change_proposals;
  v_impl date;
  r record;
begin
  select * into v_p from public.change_proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_p.proposer_id <> uid then raise exception 'Only the proposer can extend the deadline'; end if;
  if v_p.status <> 'expired' then raise exception 'Only expired proposals can be extended'; end if;
  if p_deadline is null or p_deadline < current_date then raise exception 'New deadline must be today or later'; end if;
  v_impl := coalesce(p_implementation_date, greatest(v_p.proposed_implementation_date, p_deadline));
  if p_deadline > v_impl then raise exception 'Approval deadline must be on or before the implementation date'; end if;

  update public.change_proposals set approval_deadline = p_deadline, proposed_implementation_date = v_impl where id = p_id;
  perform public._log(p_id, uid, 'Deadline extended', jsonb_build_object(
    'old_deadline', v_p.approval_deadline, 'new_deadline', p_deadline, 'implementation_date', v_impl));
  perform public._set_status(p_id, 'pending_approval', uid, 'Deadline extended');
  for r in select approver_id from public.approval_requests where proposal_id = p_id and status <> 'approved' loop
    perform public._notify(r.approver_id, p_id, format('"%s" deadline extended to %s. Your response is still needed.', v_p.title, p_deadline));
  end loop;
  perform public._reevaluate(p_id, uid);
end $$;

create function public.mark_implemented(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_p public.change_proposals; r record;
begin
  select * into v_p from public.change_proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_p.proposer_id <> uid then raise exception 'Only the proposer can mark it implemented'; end if;
  if v_p.status <> 'approved' then raise exception 'Only approved proposals can be implemented (status: %)', v_p.status; end if;
  update public.change_proposals set implemented_at = now() where id = p_id;
  perform public._set_status(p_id, 'implemented', uid, 'Proposer confirmed the change was made');
  for r in select approver_id from public.approval_requests where proposal_id = p_id loop
    perform public._notify(r.approver_id, p_id, format('"%s" has been implemented.', v_p.title));
  end loop;
end $$;

create function public.cancel_proposal(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_p public.change_proposals; r record;
begin
  select * into v_p from public.change_proposals where id = p_id for update;
  if not found then raise exception 'Proposal not found'; end if;
  if v_p.proposer_id <> uid then raise exception 'Only the proposer can cancel'; end if;
  if v_p.status not in ('draft', 'pending_approval', 'blocked', 'expired') then
    raise exception 'A % proposal cannot be cancelled', v_p.status;
  end if;
  perform public._set_status(p_id, 'cancelled', uid, 'Cancelled by proposer');
  for r in select approver_id from public.approval_requests where proposal_id = p_id loop
    perform public._notify(r.approver_id, p_id, format('"%s" was cancelled by the proposer.', v_p.title));
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Catalog and dependency registration
-- ---------------------------------------------------------------------------
create function public.register_asset(p_type text, p_name text, p_source_name text, p_description text default '')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_id uuid;
begin
  if p_type not in ('report', 'dashboard') then raise exception 'Only reports and dashboards can be registered manually'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Name is required'; end if;
  insert into public.data_assets (type, name, source_name, owner_id, description)
  values (p_type, btrim(p_name), coalesce(nullif(btrim(p_source_name), ''), 'Unspecified'), uid, coalesce(p_description, ''))
  returning id into v_id;
  perform public._log(null, uid, 'Asset registered', jsonb_build_object('asset_id', v_id, 'type', p_type, 'name', p_name));
  return v_id;
end $$;

create function public.register_dependency(p_consumer uuid, p_field uuid default null, p_value uuid default null,
  p_note text default '') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_asset public.data_assets; v_id uuid; v_field uuid;
begin
  if (p_field is null) = (p_value is null) then raise exception 'Choose exactly one of a field or a value'; end if;
  select * into v_asset from public.data_assets where id = p_consumer;
  if not found or v_asset.type not in ('report', 'dashboard') then raise exception 'Consumer must be a report or dashboard'; end if;
  if v_asset.owner_id <> uid then raise exception 'You can only register dependencies for assets you own'; end if;
  v_field := coalesce(p_field, (select field_id from public.field_values where id = p_value));
  if v_field is null then raise exception 'Target not found'; end if;
  if exists (select 1 from public.dependencies where consumer_asset_id = p_consumer
             and target_field_id is not distinct from p_field and target_value_id is not distinct from p_value) then
    raise exception 'This dependency is already registered';
  end if;
  insert into public.dependencies (consumer_asset_id, target_field_id, target_value_id, note, registered_by)
  values (p_consumer, p_field, p_value, coalesce(p_note, ''), uid) returning id into v_id;
  perform public._log(null, uid, 'Dependency registered', jsonb_build_object('dependency_id', v_id,
    'consumer', v_asset.name, 'target', public._target_label(v_field, p_value)));
  return v_id;
end $$;

create function public.update_dependency_note(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid();
begin
  if not exists (select 1 from public.dependencies d join public.data_assets a on a.id = d.consumer_asset_id
                 where d.id = p_id and a.owner_id = uid) then
    raise exception 'You can only edit dependencies of assets you own';
  end if;
  update public.dependencies set note = coalesce(p_note, '') where id = p_id;
  perform public._log(null, uid, 'Dependency updated', jsonb_build_object('dependency_id', p_id));
end $$;

create function public.delete_dependency(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_desc text;
begin
  select a.name || ' -> ' || public._target_label(coalesce(d.target_field_id, v.field_id), d.target_value_id) into v_desc
  from public.dependencies d join public.data_assets a on a.id = d.consumer_asset_id
  left join public.field_values v on v.id = d.target_value_id
  where d.id = p_id and a.owner_id = uid;
  if v_desc is null then raise exception 'You can only remove dependencies of assets you own'; end if;
  delete from public.dependencies where id = p_id;
  perform public._log(null, uid, 'Dependency removed', jsonb_build_object('dependency_id', p_id, 'description', v_desc));
end $$;

create function public.mark_notification_read(p_id uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.notifications set read_at = coalesce(read_at, now()) where id = p_id and user_id = auth.uid()
$$;

create function public.mark_all_notifications_read() returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null
$$;

-- ---------------------------------------------------------------------------
-- Metadata sync: extracts the catalog for schema "sales" from information_schema / pg_enum.
-- ---------------------------------------------------------------------------
create function public._sync_metadata(p_actor uuid) returns jsonb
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

  -- A removal is explained by an Approved proposal on that table, or one implemented since the last snapshot.
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_unexplained from jsonb_array_elements(v_removed) r
  where not exists (
    select 1 from public.change_proposals pr
    join public.asset_fields f on f.id = pr.target_field_id
    join public.data_assets a on a.id = f.asset_id
    where a.schema_name = 'sales' and a.name = r->>'table'
      and (pr.status = 'approved'
           or (pr.status = 'implemented' and pr.implemented_at >= coalesce(v_prev_at, '-infinity'::timestamptz))));

  -- Mark everything in sales absent, then upsert what exists now.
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
      join public.asset_fields f on f.id = coalesce(d.target_field_id, v.field_id)
      join public.data_assets ta on ta.id = f.asset_id
      cross join jsonb_array_elements(v_unexplained) r
      where ta.schema_name = 'sales' and ta.name = r->>'table' and (
            r->>'kind' = 'table'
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

create function public.sync_metadata() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid();
begin
  if exists (select 1 from public.data_assets where type = 'table')
     and not exists (select 1 from public.data_assets where type = 'table' and owner_id = uid) then
    raise exception 'Only data owners (owners of a catalog table) can sync metadata';
  end if;
  return public._sync_metadata(uid);
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: internal helpers are private; the API surface is granted to authenticated only.
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.impact_for_target(uuid, uuid, text),
  public.expire_due_proposals(),
  public.save_draft(uuid, jsonb),
  public.submit_proposal(uuid),
  public.decide_approval(uuid, text, text, date),
  public.resolve_time_request(uuid, uuid, boolean),
  public.revise_proposal(uuid, jsonb),
  public.extend_deadline(uuid, date, date),
  public.mark_implemented(uuid),
  public.cancel_proposal(uuid),
  public.register_asset(text, text, text, text),
  public.register_dependency(uuid, uuid, uuid, text),
  public.update_dependency_note(uuid, text),
  public.delete_dependency(uuid),
  public.mark_notification_read(uuid),
  public.mark_all_notifications_read(),
  public.sync_metadata()
to authenticated;
