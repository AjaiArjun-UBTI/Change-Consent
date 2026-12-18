import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const { password, users } = JSON.parse(readFileSync(new URL("../src/lib/demo-users.json", import.meta.url), "utf8"));
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const existing = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) throw error;
  data.users.forEach((u) => existing.set(u.email, u.id));
  if (data.users.length < 200) break;
}

const ids = [];
for (const u of users) {
  let id = existing.get(u.email);
  if (id) {
    const { error } = await admin.auth.admin.updateUserById(id, { password, email_confirm: true });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    if (error) throw error;
    id = data.user.id;
  }
  ids.push(id);
}

const [dev, sales, finance, ops] = ids;
const { error } = await admin.rpc("seed_demo", { p_dev: dev, p_sales: sales, p_finance: finance, p_ops: ops });
if (error) throw error;
const { error: extrasError } = await admin.rpc("seed_demo_extras", { p_dev: dev, p_sales: sales, p_finance: finance, p_ops: ops });
if (extrasError) throw extrasError;
// seed_demo assigns roles by position; make sure they match demo-users.json.
for (const [i, u] of users.entries()) {
  const { error: roleError } = await admin.from("profiles").update({ role: u.role }).eq("id", ids[i]);
  if (roleError) throw roleError;
}
console.log("Seeded demo data for", users.map((u) => u.email).join(", "));
