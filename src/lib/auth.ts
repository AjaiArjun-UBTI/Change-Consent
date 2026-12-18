import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/**
 * Returns an authenticated Supabase client plus the caller's profile; redirects to /login otherwise.
 * Memoised per request so the layout and the page don't repeat the same round trips.
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  // getClaims verifies the JWT locally instead of calling the Auth server on every render.
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  // Lazy expiry: evaluate deadlines whenever proposals are read.
  const [{ data: profile }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.rpc("expire_due_proposals"),
  ]);
  // A valid token for a user whose profile is gone (deleted or re-seeded): send them to sign in again.
  if (!profile) redirect("/login?stale=1");
  return { supabase, me: profile as Profile };
});
