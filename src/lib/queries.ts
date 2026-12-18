import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApprovalRequest, AuditEvent, ChangeProposal } from "@/lib/types";
import { changeSentence } from "@/lib/changes";

export const PROPOSAL_SELECT =
  "*, proposer:profiles!proposer_id(display_name), approval_requests(status), " +
  "field:asset_fields!target_field_id(name, data_type, asset:data_assets(name, schema_name)), " +
  "value:field_values!target_value_id(value)";

export type ProposalRow = ChangeProposal & {
  proposer: { display_name: string } | null;
  approval_requests: Pick<ApprovalRequest, "status">[];
  field: { name: string; data_type: string; asset: { name: string; schema_name: string | null } | null } | null;
  value: { value: string } | null;
};

export function proposalSentence(p: ProposalRow): string {
  const a = p.field?.asset;
  return changeSentence({
    change_type: p.change_type,
    column: [a?.schema_name, a?.name, p.field?.name].filter(Boolean).join("."),
    value: p.value?.value,
    currentDataType: p.field?.data_type,
    proposed_name: p.proposed_name,
    proposed_data_type: p.proposed_data_type,
  });
}

export function targetLabel(p: Pick<ProposalRow, "field" | "value">): string {
  const a = p.field?.asset;
  const base = [a?.schema_name, a?.name, p.field?.name].filter(Boolean).join(".");
  return p.value ? `${base} = ${p.value.value}` : base;
}

export function outstandingOf(p: Pick<ProposalRow, "approval_requests">): number {
  return p.approval_requests.filter((r) => r.status !== "approved").length;
}

export type AuditRow = AuditEvent & {
  actor: { display_name: string } | null;
  proposal: { title: string } | null;
};

export const AUDIT_SELECT = "*, actor:profiles!actor_id(display_name), proposal:change_proposals!proposal_id(title)";

export async function recentAudit(supabase: SupabaseClient, limit: number, proposalId?: string | null) {
  let q = supabase.from("audit_events").select(AUDIT_SELECT).order("id", { ascending: false }).limit(limit);
  if (proposalId) q = q.eq("proposal_id", proposalId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AuditRow[];
}

export function describeEvent(e: Pick<AuditEvent, "event_type" | "details">): string {
  const d = e.details as Record<string, unknown>;
  const s = (k: string) => (d[k] === null || d[k] === undefined ? "" : String(d[k]));
  switch (e.event_type) {
    case "Status changed":
      return `${s("from")} → ${s("to")}${d.why ? ` (${s("why")})` : ""}`;
    case "Approval decision":
      return `${s("from")} → ${s("to")}${d.reason ? `: ${s("reason")}` : ""}${
        d.suggested_deadline ? ` (suggested ${s("suggested_deadline")})` : ""
      }`;
    case "Proposal submitted":
      return `${d.change ? `${s("change")}. ` : ""}${s("impacted_dependencies")} impacted dependencies, ${s("required_approvers")} required approvers`;
    case "Time request resolved":
      return `${d.accepted ? "Accepted" : "Declined"}${d.new_deadline ? `; new deadline ${s("new_deadline")}` : ""}`;
    case "Proposal revised":
      return `Version ${s("version")}; all decisions reset`;
    case "Deadline extended":
      return `${s("old_deadline")} → ${s("new_deadline")}`;
    case "Metadata synced":
      return `${s("tables")} tables, ${s("fields")} fields, ${s("values")} values; ${s("added")} added, ${s("removed")} removed`;
    case "Change requested":
      return `Request: ${s("title")}`;
    case "Request converted":
      return "Request turned into a draft proposal";
    case "Request declined":
      return `Declined: ${s("title")}`;
    case "Change allowed under proposal":
      return `${((d.items as string[] | undefined) ?? []).join("; ")}, matching “${s("title")}”`;
    case "Column added":
    case "Value added":
      return `${s("item")}. Not governed; table watchers were told.`;
    case "Guard has no baseline":
      return s("note");
    case "Guard bypassed":
      return `${((d.items as string[] | undefined) ?? (d.statements as string[] | undefined) ?? []).join("; ")}. Allowed because the guard bypass was on.`;
    case "Unapproved database change":
      return `${((d.items as string[] | undefined) ?? (d.statements as string[] | undefined) ?? []).join("; ")}. No approved proposal explains it.`;
    case "Guard mode changed":
      return `Database guard set to “${s("mode")}”`;
    case "Unapproved change detected": {
      const removed = (d.removed as string[] | undefined) ?? [];
      const owners = ((d.affected_owners as { name: string }[] | undefined) ?? []).map((o) => o.name);
      return `Removed: ${removed.join(", ")}. Affected owners: ${owners.join(", ") || "none"}`;
    }
    case "Dependency registered":
      return `${s("consumer")} → ${s("target")}`;
    case "Dependency removed":
      return s("description");
    case "Asset registered":
      return `${s("type")}: ${s("name")}`;
    case "Draft created":
      return s("title");
    default:
      return Object.keys(d).length ? JSON.stringify(d) : "";
  }
}
