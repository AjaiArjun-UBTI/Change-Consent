# How GitHub Copilot was used on Ripple

This describes only what can be seen in the repository and its git history. Anything else is marked `[TEAM TO FILL]`.

## Visible in the repo

- **Database schema and functions** (`supabase/migrations/0001` to `0008`): tables and row-level security, the impact rule, the proposal state machine, catalog and dependency registration, metadata sync, table-level watching, the DDL guard, roles and change requests. Migrations are append-only; later changes are new files.
- **SQL tests** (`supabase/tests`, run by `scripts/test-sql.mjs` on PGlite): impact, state machine, sync, table watching, consumers, guard, roles and requests.
- **App pages and components** (`src/app`, `src/components`): login, overview, catalog, change wizard, change details, approval inbox, audit, notifications, Dependency Explorer, change requests.
- **Seed and setup** (`scripts/seed.mjs`, `src/lib/demo-users.json`, `.env.example`).
- **CI and docs** (`.github/workflows/ci.yml`, `README.md`, `.github/copilot-instructions.md`, this file).
- **Debugging with Copilot chat:** build and lint failures, slow page loads, a stale-session error after users were deleted, and the guard firing twice on a column drop were each traced and fixed in a chat session.

## Git history

`git log` shows these steps, in order: first commit, "Build Ripple steps 1-3", "rest of the changes", "added new sql & pipline feature", "added step 4", then the restyle, table watching, explorer and guard commit, polish, roles, CI, extra tests, guard bypass logging and change requests.

## Not known from the repo

- Which Copilot models were used: `[TEAM TO FILL]`
- Which chat modes or agents were used (ask, edit, agent, CLI): `[TEAM TO FILL]`
- Who on the team used Copilot for which part: `[TEAM TO FILL]`
- How much generated code was accepted unchanged versus edited by hand: `[TEAM TO FILL]`
- Prompts or custom instructions beyond `.github/copilot-instructions.md`: `[TEAM TO FILL]`
