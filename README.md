# Ripple

**Live app: https://change-consent.vercel.app**

[![CI](https://github.com/AjaiArjun-UBTI/Change-Consent/actions/workflows/ci.yml/badge.svg)](https://github.com/AjaiArjun-UBTI/Change-Consent/actions/workflows/ci.yml)

**Know who depends on your data before you change it.**

Ripple lets report, script and pipeline owners say what data they use, shows a data owner exactly who is affected by a proposed change, routes the change through approval, and (optionally) stops database changes that no approval explains.

Stack: Next.js 16 (App Router), TypeScript, Tailwind 4, shadcn/ui, `@xyflow/react`, Supabase (Postgres, Auth, RLS), Vercel.

## What it does

- **Guided registration.** Anyone can say what they use in three steps: what it is (report, dashboard, SQL script, pipeline, application), what data it uses (a tree of tables, columns and values; tick a whole table, a column, or only some values), then review and save. After saving, Ripple shows "You'll be asked before any change to…". A **Watch this table** button on every table opens the same flow.
- **Structured proposals.** A data owner states exactly what will change: a type of change from a list, the target picked from the catalog (table, column, value), and the new name or new data type where needed. Ripple writes it as one sentence, for example `Rename value "Closed" to "Completed" in sales.orders.order_status`. Impact preview shows who is affected and who must approve.
- **Approval.** Affected owners approve, object or ask for more time. Blocked proposals can be revised; deadlines never authorise a change.
- **Change requests.** A business user asks for a change; the data owner turns it into a pre-filled draft with one click, or declines with a reason.
- **Dependency map.** `/explorer` is a model-style map: consumers on the left, tables with their columns and values on the right, one line per dependency to the exact row it uses. Click a consumer or a row to see who is affected and which proposals are pending. `/explorer?proposal=<id>` shows one proposal with each owner's decision. A Map | List toggle keeps the older list view.
- **Database guard.** Checks the outcome of ALTER/DROP statements in the `sales` schema against approved proposals (see below).
- **Audit and notifications** for everything above.

Business rules live in Postgres functions (`supabase/migrations`). The browser can only read tables; every write goes through a function that checks the caller and the role.

## Roles

Two roles, enforced in the database (not just hidden in the UI):

| | Data owner | Business user |
| --- | --- | --- |
| Create and edit draft proposals, submit, revise, extend, implement, cancel | Yes (proposer only) | No |
| Sync metadata | Yes | No |
| Change the database guard mode | Yes | No |
| Turn a change request into a draft proposal, or decline it | Yes | No |
| Send a change request | No | Yes |
| Register what they use (reports, dashboards, scripts, pipelines, applications) and its dependencies | Yes | Yes |
| Approve, object or ask for more time when affected by a proposal | Yes, if affected | Yes, if affected |
| Read the catalog, proposals, audit history and own notifications | Yes | Yes |

## How the database guard works

The guard is a pair of Postgres event triggers on the `sales` schema (`ALTER TABLE`, `ALTER TYPE`, `DROP TABLE`). After a statement it **compares the catalog baseline with the live schema** and decides from the result, not from the SQL text.

- **Governed changes:** a table, column or enum value that is gone, or a column whose data type changed.
- **Not governed:** additions (a new column or enum value). They are never blocked; they are logged ("Column added" / "Value added") and the watchers of that whole table are notified.
- **An approval covers only the change it described.** A proposal explains an observed change only if all of these hold:
  - its status is `approved` or `implemented`;
  - if it is still `approved`, today is not after its implement-by date (a lapsed approval explains nothing);
  - the outcome matches: `remove_field` needs that column gone; `rename_field` needs the old column gone **and** the proposed name to exist; `change_data_type` needs the column's type to equal the proposed type; `rename_value` needs the old value gone **and** the proposed name to exist in that enum.
  - `modify_calculation` explains nothing in the database, and **dropping a table is never explained** by any proposal.
- **Modes:** `off` ignores everything; `log` allows an unexplained change, writes an "Unapproved database change" audit event and notifies owners; `block` refuses it with an error naming each item, for example `no Approved proposal explains: column sales.orders.order_status removed`.
- **Explained changes** are audited as "Change allowed under proposal" and the proposer is asked to mark it implemented.
- **Baseline stays current.** Once the guard has reported or allowed an item, it updates the catalog baseline (and the latest sync snapshot) so the item is never reported twice and a later Sync does not raise it again. Switching the guard to `log` or `block` first refreshes the baseline from the live schema, so old changes cannot block a later, innocent statement. A table with no baseline is reported ("guard has no baseline for sales.x, run Sync") and never blocked.
- **Bypass:** if the session setting `ripple.bypass` is `on`, the statement is allowed without the check, and "Guard bypassed" is written listing the tables, statements and observed items.

To check the guard is really active on your Supabase project, run [docs/guard-probe.sql](docs/guard-probe.sql) in the SQL editor.

## Accounts: sign up and sign in

- **Create account** (login page): name, optional job title, email, password (8+ characters). Supabase Auth creates the user and a database trigger (`0014_signup.sql`) creates the profile automatically.
- **New accounts are always business users.** The role is never read from what the browser sends. A data owner promotes people on the **People** page (data owners only); the database refuses to demote the last data owner.
- **Sign in** with email and password. The demo user picker is still there for the demo.
- **Email confirmation:** if Supabase has "Confirm email" turned on (the default), the user opens the link in the email and lands on `/auth/callback`, which signs them in. In Supabase, **Authentication > URL Configuration**, add `http://localhost:3000/auth/callback` and your deployed `https://<your-app>/auth/callback` to the redirect URLs. For a quick demo you can turn "Confirm email" off under **Authentication > Providers > Email**.
- Re-running `npm run seed` resets demo data but keeps the profiles of people who signed up.
- If a data owner does not exist yet (a brand new project that was not seeded), promote the first one in the SQL editor: `update public.profiles set role = 'data_owner' where id = '<user id>';`.

## Setup

1. Create a Supabase project.
2. Run the migrations in order in the SQL editor (or `supabase db push`):
   `supabase/migrations/0001_schema.sql` through `0014_signup.sql`. Migrations are append-only; never edit one that has been applied.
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

1. Sign in as **Meera** (business user). On the Catalog, click **Register what I use** and register "Monthly sales report": pick *Report*, then in the tree tick `orders` > `order_status` and, under it, the value `Closed`. On the confirmation panel you see "You'll be asked before any change to…".
2. Meera opens **Requests** and files a request: rename the value `Closed` to `Completed` on `sales.orders.order_status` (kind of change: *Rename a value*, new value `Completed`).
3. Sign in as **Arun** (data owner). Open **Requests** (or the Approval inbox), click **Turn into proposal**, review the stakeholders and **Implement by** date, and submit.
   - 3b. On the proposal page click **See on the map**: the changing value is red and each affected consumer shows its owner's decision as a coloured ring.
4. Sign in as **Karthik** and **Divya** (each owns something that depends on it). One approves; the other asks for more time. Arun accepts the extension. Everyone approves, including Meera. The proposal becomes Approved.
5. As a database user, in the Supabase SQL editor with the guard in **block** mode:
   - `alter type sales.order_status rename value 'Closed' to 'Other';` is refused (the approval says `Completed`).
   - Removing a different column, for example `alter table sales.orders drop column discount_code;`, is refused too, even though the table has an approved proposal.
6. Run the approved rename: `alter type sales.order_status rename value 'Closed' to 'Completed';`. It goes through. **Audit history** shows "Change allowed under proposal".
7. Arun marks the proposal **Implemented**. Open **Audit history** to show the full trail.

## Limitations

- Impact analysis only sees registered dependencies. Anything nobody has registered is not detected.
- The bypass setting can be set by any database session. It is logged ("Guard bypassed"), not prevented, so the guard is a guardrail, not a security boundary.
- Rename detection checks the outcome (old name gone, proposed name present). It cannot prove that nothing else happened in the same statement.
- The catalog baseline depends on **Sync metadata** or on the guard keeping it current. Changes made while the guard is `off` are only picked up by Sync or when the guard is switched on.
- The guard only watches the `sales` schema, and needs event-trigger privileges on the database. If the SQL editor role cannot create them, the migration prints a notice and the guard is not active.
- In `block` mode a refused statement is rolled back and therefore not recorded; only the error message shows it.
- A dropped column is reported as an `ALTER TABLE` on the table, not by column name, in the "Guard bypassed" statement list (the observed item list does name it).
- Change requests offer the five existing change types; there is no "add a value" type.

## Tests

`npm test` (alias `npm run test:sql`) runs the SQL test files in `supabase/tests` against in-memory Postgres (PGlite). No Supabase project is needed. They cover:

- impact matching (value, field and whole-table dependencies);
- the proposal state machine (approve, object, time requests, expiry, extension, implement, cancel);
- metadata sync and unapproved-change detection, including table watchers;
- script owners becoming approvers, deadlines never authorizing, and immutable snapshots;
- structured proposals (each change type rejects missing or invalid extras at submit);
- the guard: modes, bypass logging, and the outcome rules (remove, rename, data type, rename value, lapsed approvals, statuses, table drops, additions, baseline refresh);
- the two roles, sign-up (profile created as a business user, role in the sign-up data ignored, promotion, last-owner rule), change requests, `register_consumer`, the extra demo data, and the demo script end to end.

Not covered by the tests: row-level security (PGlite runs as superuser), event triggers on a real Supabase role, and the UI.

CI (`.github/workflows/ci.yml`) runs `npm test`, `npm run lint` and `npm run build` on every push and pull request.

## How we used GitHub Copilot

See [docs/copilot-usage.md](docs/copilot-usage.md).
