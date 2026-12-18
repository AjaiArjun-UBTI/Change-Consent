# Ripple

**Live app: https://change-consent.vercel.app**

[![CI](https://github.com/AjaiArjun-UBTI/Change-Consent/actions/workflows/ci.yml/badge.svg)](https://github.com/AjaiArjun-UBTI/Change-Consent/actions/workflows/ci.yml)

**Know who depends on your data before you change it.**

Ripple lets report, script and pipeline owners register what they depend on, shows a data owner exactly who is affected by a proposed change, and routes the change through approval with a full audit trail.

Stack: Next.js 16 (App Router), TypeScript, Tailwind 4, shadcn/ui, Supabase (Postgres, Auth, RLS), Vercel.

## Scope

Built: schema and seed, demo login, two enforced roles, `sales` schema metadata sync, dependency registration (reports, dashboards, SQL scripts, pipelines, applications; on a value, a field or a whole table), change requests from business users, proposal wizard with live impact analysis, approval inbox, state machine, change details, audit history, in-app notifications, Dependency Explorer (list view), and a database DDL guard (off / log / block) for the `sales` schema.

Business rules live in Postgres functions (`supabase/migrations`). The browser can only read tables; every write goes through a function that checks the caller.

## Roles

Two roles, enforced in the database (not just hidden in the UI):

| | Data owner | Business user |
| --- | --- | --- |
| Create and edit draft proposals, submit, revise, extend, implement, cancel | Yes (proposer only) | No |
| Sync metadata | Yes | No |
| Change the database guard mode | Yes | No |
| Turn a change request into a draft proposal, or decline it | Yes | No |
| Send a change request | No | Yes |
| Register reports, scripts, pipelines, applications and their dependencies (own assets only) | Yes | Yes |
| Approve, object or ask for more time when affected by a proposal | Yes, if affected | Yes, if affected |
| Read the catalog, proposals, audit history and own notifications | Yes | Yes |

## Setup

1. Create a Supabase project.
2. Run the migrations in order in the SQL editor (or `supabase db push`):
   `supabase/migrations/0001_schema.sql` through `0009_seed_where_clause.sql`. Migrations are append-only; never edit one that has been applied.
3. Copy `.env.example` to `.env.local` and fill in the URL, anon key and service-role key (Project Settings, API).
4. `npm install`, then `npm run seed` (creates the 4 demo users and demo data; safe to re-run, it resets everything).
5. `npm run dev` and open http://localhost:3000.

Vercel: import the repo and set only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Do not set the service-role key there.

## Demo users

Password for all: `ripple-demo-2026` (the login page has a user picker).

| User | Title | Role |
| --- | --- | --- |
| Arun Kumar | Data owner | `data_owner` |
| Meera Nair | Sales Manager | `business_user` |
| Karthik Rao | Finance Analyst | `business_user` |
| Divya Menon | Operations Manager | `business_user` |

## Demo script

1. Arun runs **Sync metadata** in the Catalog.
2. Arun proposes renaming `Closed` to `Completed` on `sales.orders.order_status`. The impact preview shows the affected reports, scripts and owners.
3. Arun submits; the proposal is on hold.
4. Arun tries `alter type sales.order_status rename value 'Closed' to 'Completed'` in the SQL editor. In `log` mode it is recorded and owners are notified; in `block` mode it is refused.
5. Meera approves.
6. Karthik requests more time.
7. Arun accepts the extension; Karthik and Divya approve.
8. The proposal becomes Approved; Arun runs the change and marks it Implemented.
9. **Audit history** shows the full sequence.

Optional: as Meera, open **Requests** and send a change request; as Arun, turn it into a pre-filled draft from the **Approval inbox**.

## Known limitations

- Impact analysis only sees registered dependencies. Anything nobody has registered is not detected.
- Metadata sync detects removals but not data-type changes or added values. (The guard catches type changes as they happen when it is active.)
- The guard is coarse: any Approved proposal on a table allows changes to that table.
- The bypass is a session setting (`ripple.bypass`), so the guard is a guardrail, not a security boundary. Using it is recorded as "Guard bypassed".
- In `block` mode a refused statement is rolled back and therefore not recorded; only the error message shows it.
- The guard needs event-trigger privileges on the database. If the SQL editor role cannot create them, the migration prints a notice and the guard is not active.
- Dropped columns are reported by the guard as an `ALTER TABLE` on the table, without the column name.
- Change requests offer the existing change types only; there is no "add a value" type.

## Tests

`npm test` (alias `npm run test:sql`) runs the SQL test files in `supabase/tests` against in-memory Postgres (PGlite). No Supabase project is needed. They cover:

- impact matching (value, field and whole-table dependencies);
- the proposal state machine (approve, object, time requests, expiry, extension, implement, cancel);
- metadata sync and unapproved-change detection, including table watchers;
- script owners becoming approvers, deadlines never authorizing, and immutable snapshots;
- the DDL guard modes and bypass logging;
- the two roles;
- change requests.

CI (`.github/workflows/ci.yml`) runs `npm test`, `npm run lint` and `npm run build` on every push and pull request.

## How we used GitHub Copilot

See [docs/copilot-usage.md](docs/copilot-usage.md).
