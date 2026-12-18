// Runs the SQL tests against an in-memory Postgres (PGlite). No Supabase project needed.
// Usage: npm run test:sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../supabase/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(p, "utf8");
const IDS = [1, 2, 3, 4].map((n) => `00000000-0000-0000-0000-00000000000${n}`);

const db = new PGlite();
const step = async (label, fn) => {
  try {
    await fn();
  } catch (e) {
    console.error(`SETUP FAIL (${label}): ${e.message}${e.position ? ` @pos ${e.position}` : ""}${e.where ? `\n${e.where}` : ""}`);
    process.exit(1);
  }
};
await step("shim", () => db.exec(read(join(root, "tests", "00_shim.sql"))));
for (const f of readdirSync(join(root, "migrations")).sort()) {
  await step(f, () => db.exec(read(join(root, "migrations", f))));
}

const reseed = async () => {
  await db.exec(`insert into auth.users (id, email) values ${IDS.map((i) => `('${i}', '${i}@demo')`).join(",")}
    on conflict do nothing;
    select public.seed_demo('${IDS[0]}', '${IDS[1]}', '${IDS[2]}', '${IDS[3]}');
    select set_config('request.jwt.claim.sub', '', false);`);
};

let failed = false;
const tests = readdirSync(join(root, "tests")).filter((f) => /^[1-9]\d_.*\.sql$/.test(f)).sort();
for (const f of tests) {
  await step("reseed", () => reseed());
  try {
    await db.exec(read(join(root, "tests", f)));
    console.log(`PASS ${f}`);
  } catch (e) {
    failed = true;
    console.error(`FAIL ${f}: ${e.message}${e.where ? `\n${e.where}` : ""}`);
  }
}
process.exit(failed ? 1 : 0);
