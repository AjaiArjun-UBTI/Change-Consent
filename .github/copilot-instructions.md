# Copilot instructions for Ripple

- **Business rules live in Postgres functions** (`supabase/migrations/*.sql`, `SECURITY DEFINER`). The browser can only read tables (RLS select policies); all writes go through RPC functions that check the caller and role. Do not add client-side write paths.
- **Migrations are append-only.** Never edit an applied migration. Add the next numbered file (`0009_...`) and use `create or replace` for functions.
- **Roles:** `data_owner` and `business_user` (`profiles.role`). Use `public._require_role(...)` in functions to enforce them.
- **Tests:** `npm test` runs `supabase/tests/*.sql` on PGlite (no Supabase needed). Add a test file for every new rule. Also run `npm run lint` and `npm run build`; CI runs all three.
- **Never expose the service-role key.** It is only for `scripts/seed.mjs` via `.env.local` (git-ignored). Do not set it in Vercel or use it in `src/`.
- **Demo users and seed:** `npm run seed` creates Arun Kumar (data owner), Meera Nair, Karthik Rao and Divya Menon (business users), password `ripple-demo-2026`, and resets all demo data.
- **Next.js 16:** `proxy.ts` replaces middleware, `params` and `searchParams` are Promises, and server action files may export only async functions.
- Impact analysis only knows about registered dependencies; do not claim otherwise in the UI or docs.
