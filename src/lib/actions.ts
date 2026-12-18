"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import demo from "@/lib/demo-users.json";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult, DraftInput, ImpactRow } from "@/lib/types";

async function rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<ActionResult<T>> {
  const supabase = await createClient();
  // Lazy expiry: evaluate deadlines before any state change (separate transaction so it persists).
  await supabase.rpc("expire_due_proposals");
  const { data, error } = await supabase.rpc(name, args);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, data: data as T };
}

export async function signInDemo(formData: FormData): Promise<ActionResult> {
  const email = String(formData.get("email") ?? "");
  if (!demo.users.some((u) => u.email === email)) return { ok: false, error: "Unknown demo user" };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: demo.password });
  if (error) return { ok: false, error: `${error.message}. Has the seed script been run?` };
  redirect("/");
}

export async function signInWithEmail(formData: FormData): Promise<ActionResult> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { ok: false, error: "Enter your email and password." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { ok: false, error: /not confirmed/i.test(error.message) ? "Confirm your email first: open the link we sent you." : "Wrong email or password." };
  }
  redirect("/");
}

/** Creates an account. New accounts are always business users; a data owner can promote them later. */
export async function signUpAccount(formData: FormData): Promise<ActionResult<"confirm">> {
  const displayName = String(formData.get("displayName") ?? "").trim();
  const roleTitle = String(formData.get("roleTitle") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!displayName) return { ok: false, error: "Enter your name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Enter a valid email address." };
  if (password.length < 8) return { ok: false, error: "Use a password of at least 8 characters." };

  const h = await headers();
  const host = h.get("host") ?? "";
  const origin = h.get("origin") ?? `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName, role_title: roleTitle }, emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) return { ok: false, error: error.message };
  // Supabase hides existing emails by returning a user with no identities.
  if (data.user && (data.user.identities?.length ?? 1) === 0) return { ok: false, error: "An account with that email already exists. Sign in instead." };
  if (data.session) redirect("/");
  return { ok: true, data: "confirm" };
}

export async function setUserRole(userId: string, role: string) {
  return rpc("set_user_role", { p_user: userId, p_role: role });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function syncMetadata() {
  return rpc("sync_metadata");
}

export async function registerAsset(type: string, name: string, source: string, description: string) {
  return rpc<string>("register_asset", { p_type: type, p_name: name, p_source_name: source, p_description: description });
}

export type DependencyTarget = { table: string; field: string | null; value: string | null };

export async function registerConsumer(name: string, type: string, source: string, deps: DependencyTarget[]) {
  return rpc<string>("register_consumer", { p_name: name, p_type: type, p_source: source, p_deps: deps });
}

export async function registerDependency(consumer: string, field: string | null, value: string | null, note: string, asset: string | null = null) {
  return rpc<string>("register_dependency", { p_consumer: consumer, p_field: field, p_value: value, p_note: note, p_asset: asset });
}

export async function deleteDependency(id: string) {
  return rpc("delete_dependency", { p_id: id });
}

export async function setGuardMode(mode: string) {
  return rpc("set_guard_mode", { p_mode: mode });
}

export async function createChangeRequest(input: {
  field: string;
  value: string | null;
  changeType: string;
  title: string;
  details: string;
  reason: string;
  proposedName?: string;
  proposedDataType?: string;
}) {
  return rpc<string>("create_change_request", {
    p_field: input.field,
    p_value: input.value,
    p_type: input.changeType,
    p_title: input.title,
    p_details: input.details,
    p_reason: input.reason,
    p_proposed_name: input.proposedName || null,
    p_proposed_data_type: input.proposedDataType || null,
  });
}

export async function convertChangeRequest(id: string) {
  return rpc<string>("convert_change_request", { p_id: id });
}

export async function declineChangeRequest(id: string, reason: string) {
  return rpc("decline_change_request", { p_id: id, p_reason: reason });
}

export async function previewImpact(
  fieldId: string,
  valueId: string | null,
  changeType: string,
): Promise<ActionResult<ImpactRow[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("impact_for_target", {
    p_field: fieldId,
    p_value: valueId,
    p_type: changeType,
  });
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as Pick<ImpactRow, "dependency_id" | "consumer_asset_id" | "owner_id" | "match_type" | "target_label">[];
  if (rows.length === 0) return { ok: true, data: [] };
  const { data: assets, error: e2 } = await supabase
    .from("data_assets")
    .select("id, name, type, owner:profiles(display_name)")
    .in("id", rows.map((r) => r.consumer_asset_id));
  if (e2) return { ok: false, error: e2.message };
  const byId = new Map((assets ?? []).map((a) => [a.id as string, a]));
  const out: ImpactRow[] = rows.map((r) => {
    const a = byId.get(r.consumer_asset_id);
    const owner = a?.owner as unknown as { display_name: string } | null;
    return {
      ...r,
      asset_name: (a?.name as string) ?? "Unknown asset",
      asset_type: (a?.type as ImpactRow["asset_type"]) ?? "report",
      owner_name: owner?.display_name ?? "Unknown owner",
    };
  });
  return { ok: true, data: out };
}

export async function saveDraft(id: string | null, input: Partial<DraftInput>) {
  return rpc<string>("save_draft", { p_id: id, p: input });
}

export async function submitProposal(id: string) {
  return rpc("submit_proposal", { p_id: id });
}

export async function decideApproval(proposalId: string, decision: string, reason: string, suggested: string | null) {
  return rpc("decide_approval", {
    p_proposal_id: proposalId,
    p_decision: decision,
    p_reason: reason || null,
    p_suggested_deadline: suggested || null,
  });
}

export async function resolveTimeRequest(proposalId: string, approverId: string, accept: boolean) {
  return rpc("resolve_time_request", { p_proposal_id: proposalId, p_approver_id: approverId, p_accept: accept });
}

export async function reviseProposal(id: string, input: Partial<DraftInput>) {
  return rpc("revise_proposal", { p_id: id, p: input });
}

export async function extendDeadline(id: string, deadline: string, implementation: string | null) {
  return rpc("extend_deadline", { p_id: id, p_deadline: deadline, p_implementation_date: implementation || null });
}

export async function markImplemented(id: string) {
  return rpc("mark_implemented", { p_id: id });
}

export async function cancelProposal(id: string) {
  return rpc("cancel_proposal", { p_id: id });
}

export async function markNotificationRead(id: string) {
  return rpc("mark_notification_read", { p_id: id });
}

export async function markAllNotificationsRead() {
  return rpc("mark_all_notifications_read");
}
