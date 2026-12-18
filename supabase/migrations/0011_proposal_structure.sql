-- Ripple 0011: structured proposals. A proposal now states exactly what will change (new name / new data type),
-- so the guard (0012) can check the database against it. Run once on top of 0001-0010.
-- (The round's brief called this 0009; 0009 and 0010 were already used by the seed fixes.)

alter table public.change_proposals add column if not exists proposed_name text;
alter table public.change_proposals add column if not exists proposed_data_type text;
alter table public.change_requests add column if not exists proposed_name text;
alter table public.change_requests add column if not exists proposed_data_type text;

-- One plain sentence describing the change. The guard and the UI use the same wording.
create or replace function public._change_summary(p public.change_proposals) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tbl text; v_col text; v_type text; v_val text;
begin
  select concat_ws('.', a.schema_name, a.name), f.name, f.data_type into v_tbl, v_col, v_type
  from public.asset_fields f join public.data_assets a on a.id = f.asset_id where f.id = p.target_field_id;
  select value into v_val from public.field_values where id = p.target_value_id;
  return case p.change_type
    when 'rename_value' then format('Rename value "%s" to "%s" in %s.%s', v_val, p.proposed_name, v_tbl, v_col)
    when 'rename_field' then format('Rename column %s.%s to %s', v_tbl, v_col, p.proposed_name)
    when 'remove_field' then format('Remove column %s.%s', v_tbl, v_col)
    when 'change_data_type' then format('Change the data type of %s.%s from %s to %s', v_tbl, v_col, v_type, p.proposed_data_type)
    else format('Change how %s.%s is calculated (report side only, no database change)', v_tbl, v_col)
  end;
end $$;

-- Readiness checks. Structure is enforced at submit and revise, never at draft, so old drafts keep working.
create or replace function public._check_ready(p public.change_proposals) returns void language plpgsql as $$
declare v_asset uuid; v_name text; v_type text; v_name_in text := btrim(coalesce(p.proposed_name, ''));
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

  select f.asset_id, f.name, f.data_type into v_asset, v_name, v_type from public.asset_fields f where f.id = p.target_field_id;

  if p.change_type = 'rename_field' then
    if v_name_in = '' then raise exception 'A new column name is required'; end if;
    if v_name_in !~ '^[a-z_][a-z0-9_]{0,62}$' then
      raise exception 'The new column name must be a lowercase identifier (letters, digits and underscores, not starting with a digit)';
    end if;
    if v_name_in = v_name or exists (select 1 from public.asset_fields where asset_id = v_asset and name = v_name_in and is_present) then
      raise exception 'A column named "%" already exists on that table', v_name_in;
    end if;
  elsif p.change_type = 'rename_value' then
    if v_name_in = '' then raise exception 'A new value is required'; end if;
    if exists (select 1 from public.field_values where field_id = p.target_field_id and value = v_name_in and is_present) then
      raise exception 'The value "%" already exists on that column', v_name_in;
    end if;
  elsif p.change_type = 'change_data_type' then
    if coalesce(p.proposed_data_type, '') not in ('text', 'integer', 'bigint', 'numeric', 'boolean', 'date',
        'timestamp without time zone', 'timestamp with time zone', 'uuid', 'jsonb') then
      raise exception 'Choose a new data type from the list';
    end if;
    if p.proposed_data_type = v_type then raise exception 'The column already has the data type %', v_type; end if;
  end if;
end $$;

-- save_draft: as 0006, plus the two structured fields.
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
      proposed_definition, reason, proposed_implementation_date, approval_deadline, implementation_notes, proposer_id,
      proposed_name, proposed_data_type)
    values (coalesce(p->>'title', ''), v_field, v_value, p->>'change_type',
      coalesce(p->>'current_definition', ''), coalesce(p->>'proposed_definition', ''), coalesce(p->>'reason', ''),
      nullif(p->>'proposed_implementation_date', '')::date, nullif(p->>'approval_deadline', '')::date,
      coalesce(p->>'implementation_notes', ''), uid,
      nullif(btrim(p->>'proposed_name'), ''), nullif(btrim(p->>'proposed_data_type'), ''))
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
    implementation_notes = coalesce(p->>'implementation_notes', implementation_notes),
    proposed_name = case when p ? 'proposed_name' then nullif(btrim(p->>'proposed_name'), '') else proposed_name end,
    proposed_data_type = case when p ? 'proposed_data_type' then nullif(btrim(p->>'proposed_data_type'), '') else proposed_data_type end
  where id = p_id;
  perform public._log(p_id, uid, 'Draft updated', '{}'::jsonb);
  return p_id;
end $$;

-- submit_proposal: as 0002; the audit event now carries the plain-language change.
create or replace function public.submit_proposal(p_id uuid) returns void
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
    'impacted_dependencies', v_impacts, 'required_approvers', v_approvers, 'change', public._change_summary(v_p),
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

-- revise_proposal: as 0002, plus the two structured fields (re-validated by _check_ready).
create or replace function public.revise_proposal(p_id uuid, p jsonb) returns void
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
    proposed_name = case when p ? 'proposed_name' then nullif(btrim(p->>'proposed_name'), '') else proposed_name end,
    proposed_data_type = case when p ? 'proposed_data_type' then nullif(btrim(p->>'proposed_data_type'), '') else proposed_data_type end,
    version = version + 1
  where id = p_id returning * into v_new;
  perform public._check_ready(v_new);

  update public.approval_requests set status = 'pending', reason = null, suggested_deadline = null, decided_at = null
  where proposal_id = p_id;

  perform public._log(p_id, uid, 'Proposal revised', jsonb_build_object('version', v_new.version,
    'change', public._change_summary(v_new),
    'previous', jsonb_build_object('title', v_p.title, 'current_definition', v_p.current_definition,
      'proposed_definition', v_p.proposed_definition, 'reason', v_p.reason,
      'approval_deadline', v_p.approval_deadline, 'implementation_date', v_p.proposed_implementation_date)));
  perform public._set_status(p_id, 'pending_approval', uid, 'Proposal revised; all decisions reset');
  for r in select approver_id from public.approval_requests where proposal_id = p_id loop
    perform public._notify(r.approver_id, p_id, format('"%s" was revised (v%s). Please review again.', v_new.title, v_new.version));
  end loop;
  perform public._reevaluate(p_id, uid);
end $$;

-- create_change_request: two optional extra arguments.
drop function if exists public.create_change_request(uuid, uuid, text, text, text, text);
create function public.create_change_request(p_field uuid, p_value uuid, p_type text, p_title text,
  p_details text, p_reason text, p_proposed_name text default null, p_proposed_data_type text default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); v_id uuid; r record;
begin
  perform public._require_role('business_user', 'request changes');
  if btrim(coalesce(p_title, '')) = '' then raise exception 'A short title is required'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'A reason is required'; end if;
  if not exists (select 1 from public.asset_fields where id = p_field) then raise exception 'Target field not found'; end if;
  if p_value is not null and not exists (select 1 from public.field_values where id = p_value and field_id = p_field) then
    raise exception 'Target value does not belong to the target field';
  end if;
  insert into public.change_requests (requester_id, target_field_id, target_value_id, change_type, title, details, reason,
    proposed_name, proposed_data_type)
  values (uid, p_field, p_value, p_type, btrim(p_title), coalesce(p_details, ''), btrim(p_reason),
    nullif(btrim(p_proposed_name), ''), nullif(btrim(p_proposed_data_type), '')) returning id into v_id;
  perform public._log(null, uid, 'Change requested', jsonb_build_object('request_id', v_id, 'title', btrim(p_title)));
  for r in select id from public.profiles where role = 'data_owner' loop
    perform public._notify(r.id, null, public._name(uid) || ' requested a change: ' || btrim(p_title));
  end loop;
  return v_id;
end $$;
revoke execute on function public.create_change_request(uuid, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_change_request(uuid, uuid, text, text, text, text, text, text) to authenticated;

-- convert_change_request: copies the structured fields and pre-fills the definitions.
create or replace function public.convert_change_request(p_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public._uid(); q public.change_requests; v_draft uuid; v_cur text; v_prop text;
begin
  perform public._require_role('data_owner', 'turn requests into proposals');
  select * into q from public.change_requests where id = p_id for update;
  if not found then raise exception 'Request not found'; end if;
  if q.status <> 'open' then raise exception 'This request has already been handled'; end if;
  select coalesce((select value from public.field_values where id = q.target_value_id),
                  case when q.change_type = 'change_data_type' then f.data_type else f.name end)
  into v_cur from public.asset_fields f where f.id = q.target_field_id;
  v_prop := coalesce(q.proposed_name, q.proposed_data_type, nullif(q.details, ''), 'Removed');
  v_draft := public.save_draft(null, jsonb_build_object(
    'title', q.title, 'target_field_id', q.target_field_id, 'target_value_id', q.target_value_id,
    'change_type', q.change_type, 'current_definition', v_cur, 'proposed_definition', v_prop,
    'proposed_name', q.proposed_name, 'proposed_data_type', q.proposed_data_type,
    'reason', q.reason || ' (requested by ' || public._name(q.requester_id) || ')',
    'proposed_implementation_date', current_date + 14, 'approval_deadline', current_date + 7));
  update public.change_requests set status = 'converted', proposal_id = v_draft, decided_by = uid where id = p_id;
  perform public._log(v_draft, uid, 'Request converted', jsonb_build_object('request_id', p_id));
  perform public._notify(q.requester_id, v_draft, 'Your request "' || q.title || '" was turned into a change proposal.');
  return v_draft;
end $$;
