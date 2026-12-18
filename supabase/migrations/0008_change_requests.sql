-- Ripple 0008: change requests. A business user asks for a change; a data owner turns it into a
-- pre-filled draft proposal (or declines). Run once on top of 0001-0007.

create table if not exists public.change_requests (
  id              uuid primary key default gen_random_uuid(),
  requester_id    uuid not null references public.profiles (id),
  target_field_id uuid not null references public.asset_fields (id),
  target_value_id uuid references public.field_values (id),
  change_type     text not null check (change_type in ('rename_value', 'rename_field', 'remove_field', 'modify_calculation', 'change_data_type')),
  title           text not null check (btrim(title) <> ''),
  details         text not null default '',
  reason          text not null check (btrim(reason) <> ''),
  status          text not null default 'open' check (status in ('open', 'converted', 'declined')),
  proposal_id     uuid references public.change_proposals (id),
  decline_reason  text,
  decided_by      uuid references public.profiles (id),
  created_at      timestamptz not null default now()
);
create index if not exists change_requests_status_idx on public.change_requests (status, created_at);

alter table public.change_requests enable row level security;
drop policy if exists change_requests_select on public.change_requests;
create policy change_requests_select on public.change_requests for select to authenticated
  using (requester_id = auth.uid()
         or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'data_owner'));
grant select on public.change_requests to authenticated;

create or replace function public.create_change_request(p_field uuid, p_value uuid, p_type text, p_title text,
  p_details text, p_reason text) returns uuid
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
  insert into public.change_requests (requester_id, target_field_id, target_value_id, change_type, title, details, reason)
  values (uid, p_field, p_value, p_type, btrim(p_title), coalesce(p_details, ''), btrim(p_reason)) returning id into v_id;
  perform public._log(null, uid, 'Change requested', jsonb_build_object('request_id', v_id, 'title', btrim(p_title)));
  for r in select id from public.profiles where role = 'data_owner' loop
    perform public._notify(r.id, null, public._name(uid) || ' requested a change: ' || btrim(p_title));
  end loop;
  return v_id;
end $$;

-- One click: creates a pre-filled draft owned by the calling data owner and links it to the request.
create or replace function public.convert_change_request(p_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); q public.change_requests; v_draft uuid;
begin
  perform public._require_role('data_owner', 'turn requests into proposals');
  select * into q from public.change_requests where id = p_id for update;
  if not found then raise exception 'Request not found'; end if;
  if q.status <> 'open' then raise exception 'This request has already been handled'; end if;
  v_draft := public.save_draft(null, jsonb_build_object(
    'title', q.title, 'target_field_id', q.target_field_id, 'target_value_id', q.target_value_id,
    'change_type', q.change_type, 'current_definition', '', 'proposed_definition', q.details,
    'reason', q.reason || ' (requested by ' || public._name(q.requester_id) || ')',
    'proposed_implementation_date', current_date + 14, 'approval_deadline', current_date + 7));
  update public.change_requests set status = 'converted', proposal_id = v_draft, decided_by = uid where id = p_id;
  perform public._log(v_draft, uid, 'Request converted', jsonb_build_object('request_id', p_id));
  perform public._notify(q.requester_id, v_draft, 'Your request "' || q.title || '" was turned into a change proposal.');
  return v_draft;
end $$;

create or replace function public.decline_change_request(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public._uid(); q public.change_requests;
begin
  perform public._require_role('data_owner', 'decline requests');
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'A reason is required to decline'; end if;
  select * into q from public.change_requests where id = p_id for update;
  if not found then raise exception 'Request not found'; end if;
  if q.status <> 'open' then raise exception 'This request has already been handled'; end if;
  update public.change_requests set status = 'declined', decline_reason = btrim(p_reason), decided_by = uid where id = p_id;
  perform public._log(null, uid, 'Request declined', jsonb_build_object('request_id', p_id, 'title', q.title));
  perform public._notify(q.requester_id, null, 'Your request "' || q.title || '" was declined: ' || btrim(p_reason));
end $$;

revoke execute on function public.create_change_request(uuid, uuid, text, text, text, text),
  public.convert_change_request(uuid), public.decline_change_request(uuid, text) from public, anon, authenticated;
grant execute on function public.create_change_request(uuid, uuid, text, text, text, text),
  public.convert_change_request(uuid), public.decline_change_request(uuid, text) to authenticated;
