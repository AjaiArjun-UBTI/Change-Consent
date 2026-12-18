import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/** Returns an authenticated Supabase client plus the caller's profile; redirects to /login otherwise. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  if (!profile) throw new Error("Signed in, but no Ripple profile exists for this user. Run the seed script (npm run seed).");
  // Lazy expiry: evaluate deadlines whenever proposals are read.
  await supabase.rpc("expire_due_proposals");
  return { supabase, me: profile as Profile };
}
