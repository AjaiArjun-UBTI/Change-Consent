-- Ripple: core schema. Business rules live in functions (0002); clients are read-only on tables.

-- ---------------------------------------------------------------------------
-- Monitored database (the demo "sales" schema). Only this schema is guarded.
-- ---------------------------------------------------------------------------
create schema if not exists sales;

do $$ begin
  create type sales.order_status as enum ('Open', 'Processing', 'Closed');
exception when duplicate_object then null; end $$;

create table if not exists sales.orders (
  id            bigint generated always as identity primary key,
  customer_name text not null,
  amount        numeric(12, 2) not null,
  order_status  sales.order_status not null default 'Open'
);

-- ---------------------------------------------------------------------------
-- Ripple tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  role_title   text not null,
  created_at   timestamptz not null default now()
);

create table public.data_assets (
  id          uuid primary key default gen_random_uuid(),
  type        text not null check (type in ('table', 'report', 'dashboard')),
  name        text not null,
  source_name text not null,
  schema_name text,
  owner_id    uuid not null references public.profiles (id),
  description text not null default '',
  is_present  boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index data_assets_unique on public.data_assets (type, coalesce(schema_name, ''), name);
create index data_assets_owner_idx on public.data_assets (owner_id);

create table public.asset_fields (
  id         uuid primary key default gen_random_uuid(),
  asset_id   uuid not null references public.data_assets (id) on delete cascade,
  name       text not null,
  data_type  text not null,
  is_enum    boolean not null default false,
  is_present boolean not null default true,
  unique (asset_id, name)
);

create table public.field_values (
  id         uuid primary key default gen_random_uuid(),
  field_id   uuid not null references public.asset_fields (id) on delete cascade,
  value      text not null,
  is_present boolean not null default true,
  unique (field_id, value)
);
create index field_values_field_idx on public.field_values (field_id);

create table public.dependencies (
  id                uuid primary key default gen_random_uuid(),
  consumer_asset_id uuid not null references public.data_assets (id) on delete cascade,
  target_field_id   uuid references public.asset_fields (id) on delete cascade,
  target_value_id   uuid references public.field_values (id) on delete cascade,
  note              text not null default '',
  registered_by     uuid not null references public.profiles (id),
  created_at        timestamptz not null default now(),
  constraint dependency_exactly_one_target
    check ((target_field_id is null) <> (target_value_id is null))
);
create unique index dependencies_field_unique on public.dependencies (consumer_asset_id, target_field_id)
  where target_field_id is not null;
create unique index dependencies_value_unique on public.dependencies (consumer_asset_id, target_value_id)
  where target_value_id is not null;

create table public.change_proposals (
  id                         uuid primary key default gen_random_uuid(),
  title                      text not null,
  target_field_id            uuid not null references public.asset_fields (id),
  target_value_id            uuid references public.field_values (id),
  change_type                text not null check (change_type in
    ('rename_value', 'rename_field', 'remove_field', 'modify_calculation', 'change_data_type')),
  current_definition         text not null default '',
  proposed_definition        text not null default '',
  reason                     text not null default '',
  proposed_implementation_date date,
  approval_deadline          date,
  implementation_notes       text not null default '',
  status                     text not null default 'draft' check (status in
    ('draft', 'pending_approval', 'blocked', 'approved', 'expired', 'implemented', 'cancelled')),
  proposer_id                uuid not null references public.profiles (id),
  version                    int not null default 1,
  submitted_at               timestamptz,
  implemented_at             timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint deadline_before_implementation
    check (approval_deadline is null or proposed_implementation_date is null
           or approval_deadline <= proposed_implementation_date),
  constraint value_target_matches_type
    check ((change_type = 'rename_value' and target_value_id is not null)
        or (change_type = 'modify_calculation')
        or (change_type in ('rename_field', 'remove_field', 'change_data_type') and target_value_id is null))
);
create index change_proposals_status_idx on public.change_proposals (status);
create index change_proposals_proposer_idx on public.change_proposals (proposer_id);

-- Snapshot taken at submit. dependency_id is informational only: deleting a dependency later
-- must not alter this row, so the FK nulls out instead of cascading.
create table public.change_impacts (
  id                uuid primary key default gen_random_uuid(),
  proposal_id       uuid not null references public.change_proposals (id) on delete cascade,
  dependency_id     uuid references public.dependencies (id) on delete set null,
  consumer_asset_id uuid not null references public.data_assets (id),
  owner_id          uuid not null references public.profiles (id),
  match_type        text not null check (match_type in ('exact', 'broad')),
  target_label      text not null default '',
  created_at        timestamptz not null default now()
);
create index change_impacts_proposal_idx on public.change_impacts (proposal_id);

-- Snapshot taken at submit: one row per required approver.
create table public.approval_requests (
  id                 uuid primary key default gen_random_uuid(),
  proposal_id        uuid not null references public.change_proposals (id) on delete cascade,
  approver_id        uuid not null references public.profiles (id),
  status             text not null default 'pending'
                     check (status in ('pending', 'approved', 'objected', 'time_requested')),
  reason             text,
  suggested_deadline date,
  decided_at         timestamptz,
  created_at         timestamptz not null default now(),
  unique (proposal_id, approver_id)
);
create index approval_requests_approver_idx on public.approval_requests (approver_id, status);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  proposal_id uuid references public.change_proposals (id) on delete cascade,
  message     text not null,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.audit_events (
  id          bigint generated always as identity primary key,
  proposal_id uuid references public.change_proposals (id),
  actor_id    uuid references public.profiles (id),
  event_type  text not null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_events_proposal_idx on public.audit_events (proposal_id, created_at);

create table public.metadata_snapshots (
  id         uuid primary key default gen_random_uuid(),
  snapshot   jsonb not null,
  created_at timestamptz not null default now()
);

create table public.app_settings (
  key   text primary key,
  value jsonb not null
);
insert into public.app_settings (key, value) values ('enforcement_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------
create function public.tg_set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger change_proposals_updated before update on public.change_proposals
  for each row execute function public.tg_set_updated_at();

create function public.tg_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% on % is not allowed: table is append-only', tg_op, tg_table_name;
end $$;

create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function public.tg_append_only();

create trigger approval_requests_no_delete before delete on public.approval_requests
  for each row execute function public.tg_append_only();

-- The proposer is never their own approver.
create function public.tg_no_self_approval() returns trigger language plpgsql as $$
begin
  if exists (select 1 from public.change_proposals p
             where p.id = new.proposal_id and p.proposer_id = new.approver_id) then
    raise exception 'The proposer cannot be an approver of their own proposal';
  end if;
  return new;
end $$;

create trigger approval_requests_no_self before insert or update of approver_id on public.approval_requests
  for each row execute function public.tg_no_self_approval();

-- ---------------------------------------------------------------------------
-- Row level security: authenticated users can read; nobody writes directly.
-- All writes go through SECURITY DEFINER functions (0002).
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles', 'data_assets', 'asset_fields', 'field_values', 'dependencies',
    'change_proposals', 'change_impacts', 'approval_requests', 'notifications', 'audit_events',
    'metadata_snapshots', 'app_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if t = 'notifications' then
      execute 'create policy notifications_read_own on public.notifications for select to authenticated
               using (user_id = auth.uid())';
    else
      execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    end if;
  end loop;
end $$;
