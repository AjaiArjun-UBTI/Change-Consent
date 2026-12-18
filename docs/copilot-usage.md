# How GitHub Copilot was used on Ripple

This describes only what can be seen in the repository and its git history. Anything else is marked `[TEAM TO FILL]`.

## Visible in the repo

- **Database schema and functions** (`supabase/migrations/0001` to `0013`): tables and row-level security, the impact rule, the proposal state machine, catalog and dependency registration, metadata sync, table-level watching, the DDL guard, roles, change requests, structured proposals, the outcome-checking guard and atomic consumer registration. Migrations are append-only; later changes are new files.
- **SQL tests** (`supabase/tests`, run by `scripts/test-sql.mjs` on PGlite): impact, state machine, sync, table watching, consumers, guard (basics and outcome rules), roles, requests, structured proposals, `register_consumer` and the demo extras.
- **App pages and components** (`src/app`, `src/components`): login, overview, catalog, change wizard, change details, approval inbox, audit, notifications, Dependency Explorer (map and list), change requests, and the guided registration dialog.
- **Seed and setup** (`scripts/seed.mjs`, `src/lib/demo-users.json`, `.env.example`).
- **CI and docs** (`.github/workflows/ci.yml`, `README.md`, `.github/copilot-instructions.md`, `docs/guard-probe.sql`, this file).
- **Debugging with Copilot chat:** build and lint failures, slow page loads, a stale-session error after users were deleted, the guard firing twice on a column drop, Supabase rejecting `UPDATE` without `WHERE`, and an ambiguous PostgREST embed that hid registered assets were each traced and fixed in a chat session.

## What was built in the latest round

Visible in the commits that follow the roles, CI and change-request work:

- **Structured proposals** (migration `0011`): `proposed_name` and `proposed_data_type`, validated at submit, one plain-language sentence shared by the database and the UI.
- **Guard that checks the outcome** (migration `0012`): compares the catalog baseline with the live schema and lets a change through only if an approved or implemented proposal explains it. Tests are in `supabase/tests/85_guard_outcome.sql`.
- **Guided registration** (migration `0013`, `src/components/register-dialog.tsx`): three-step dialog, "Watch this table", plain labels, and the "What you depend on" overview card.
- **Dependency map** (`src/app/(app)/explorer`): `build-graph.ts` (pure data-to-graph function), `explorer-graph.tsx` (xyflow), proposal view and side panel.
- **Docs:** the README guard section, limitations and demo script, and `docs/guard-probe.sql`.
- **Sign up and sign in** (migration `0014`, `src/app/login`, `src/app/auth/callback`, `src/app/(app)/people`): profile created by a trigger, always as a business user, promotion by data owners.
- Migration numbers in this round differ from the numbers the brief named (`0009`, `0010`) because those were already used by earlier fixes; the commit messages say so.

## Git history

`git log` shows these steps, in order: first commit, "Build Ripple steps 1-3", "rest of the changes", "added new sql & pipline feature", "added step 4", then the restyle, table watching, explorer and guard commit, polish, roles, CI, extra tests, guard bypass logging and change requests.

## Not known from the repo

- Which Copilot models were used: `[TEAM TO FILL]`
- Which chat modes or agents were used (ask, edit, agent, CLI): `[TEAM TO FILL]`
- Who on the team used Copilot for which part: `[TEAM TO FILL]`
- How much generated code was accepted unchanged versus edited by hand: `[TEAM TO FILL]`
- Prompts or custom instructions beyond `.github/copilot-instructions.md`: `[TEAM TO FILL]`
