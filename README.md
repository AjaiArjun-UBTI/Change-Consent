# Ripple

[![CI](https://github.com/AjaiArjun-UBTI/Change-Consent/actions/workflows/ci.yml/badge.svg)](https://github.com/AjaiArjun-UBTI/Change-Consent/actions/workflows/ci.yml)

**Know who depends on your data before you change it.**

Ripple lets report owners register what they depend on, shows a data owner exactly who is affected by a proposed change, and routes the change through approval with a full audit trail.

Stack: Next.js 16 (App Router), TypeScript, Tailwind 4, shadcn/ui, Supabase (Postgres, Auth, RLS), Vercel.

## Scope

Built: schema and seed, demo login, `sales` schema metadata sync, dependency registration (reports, dashboards, SQL scripts, pipelines, applications; on a value, a field or a whole table), proposal wizard with live impact analysis, approval inbox, state machine, change details, audit history, in-app notifications, Dependency Explorer (list view), and a database DDL guard (off / log / block) for the `sales` schema.

**Impact analysis covers only dependencies that have been registered in Ripple.** Unregistered consumers are not detected. The DDL guard checks that a table has an Approved proposal, not that the exact statement matches it, and needs event-trigger privileges on your database.

## Setup

1. Create a Supabase project.
2. Run the migrations in order in the SQL editor (or `supabase db push`):
   `supabase/migrations/0001_schema.sql` through `0005_ddl_guard.sql`.
3. Copy `.env.example` to `.env.local` and fill in the URL, anon key and service-role key (Project Settings, API).
4. `npm install`, then `npm run seed` (creates the 4 demo users and demo data; safe to re-run, it resets everything).
5. `npm run dev` and open http://localhost:3000.

Vercel: import the repo and set only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Do not set the service-role key there.

## Demo users

Password for all: `ripple-demo-2026` (the login page has a user picker).

| User | Role |
| --- | --- |
| Arun Kumar | Data owner (proposes changes) |
| Meera Nair | Sales Manager (approver) |
| Karthik Rao | Finance Analyst (approver) |
| Divya Menon | Operations Manager (approver) |

## Demo script

1. Sign in as Arun, open **New change**, pick `orders.order_status`, rename value `Closed` to `Completed`, and watch the impact preview list the affected reports and owners.
2. Submit. Sign in as Meera, open **Approval inbox**, approve. Karthik requests more time or objects (the change goes on hold).
3. As Arun, open the change, revise it or resolve the time request. Once all approvals are in, mark it implemented.
4. Open **Audit** to see every transition.

## Tests

`npm run test:sql` runs the state-machine, impact and sync tests against in-memory Postgres (PGlite). No Supabase needed.
