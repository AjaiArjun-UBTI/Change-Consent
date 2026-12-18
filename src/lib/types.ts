// Shared types. Keep in sync with supabase/migrations/0001_schema.sql.

export type ProposalStatus =
  | "draft"
  | "pending_approval"
  | "blocked"
  | "approved"
  | "expired"
  | "implemented"
  | "cancelled";

export type ChangeType =
  | "rename_value"
  | "rename_field"
  | "remove_field"
  | "modify_calculation"
  | "change_data_type";

export type MatchType = "exact" | "broad" | "table";
export type ApprovalStatus = "pending" | "approved" | "objected" | "time_requested";
export type AssetType = "table" | "report" | "dashboard" | "sql_script" | "pipeline" | "application";

export const CHANGE_TYPE_LABELS: Record<ChangeType, string> = {
  rename_value: "Rename a value",
  rename_field: "Rename a column",
  remove_field: "Remove a column",
  change_data_type: "Change a column's data type",
  modify_calculation: "Change how it is calculated (report side only)",
};

export const DATA_TYPES = [
  "text",
  "integer",
  "bigint",
  "numeric",
  "boolean",
  "date",
  "timestamp without time zone",
  "timestamp with time zone",
  "uuid",
  "jsonb",
] as const;

export interface Profile {
  id: string;
  display_name: string;
  role_title: string;
  role: "data_owner" | "business_user";
}

export const ROLE_LABELS: Record<Profile["role"], string> = { data_owner: "Data owner", business_user: "Business user" };

export interface DataAsset {
  id: string;
  type: AssetType;
  name: string;
  source_name: string;
  schema_name: string | null;
  owner_id: string;
  description: string;
  is_present: boolean;
  owner?: Pick<Profile, "display_name"> | null;
}

export interface FieldValue {
  id: string;
  field_id: string;
  value: string;
  is_present: boolean;
}

export interface AssetField {
  id: string;
  asset_id: string;
  name: string;
  data_type: string;
  is_enum: boolean;
  is_present: boolean;
  field_values?: FieldValue[];
}

export interface Dependency {
  id: string;
  consumer_asset_id: string;
  target_field_id: string | null;
  target_value_id: string | null;
  target_asset_id: string | null;
  note: string;
  registered_by: string;
}

export interface ChangeProposal {
  id: string;
  title: string;
  target_field_id: string;
  target_value_id: string | null;
  change_type: ChangeType;
  current_definition: string;
  proposed_definition: string;
  reason: string;
  proposed_implementation_date: string | null;
  approval_deadline: string | null;
  implementation_notes: string;
  proposed_name: string | null;
  proposed_data_type: string | null;
  status: ProposalStatus;
  proposer_id: string;
  version: number;
  submitted_at: string | null;
  implemented_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalRequest {
  id: string;
  proposal_id: string;
  approver_id: string;
  status: ApprovalStatus;
  reason: string | null;
  suggested_deadline: string | null;
  decided_at: string | null;
}

export interface ChangeImpact {
  id: string;
  proposal_id: string;
  dependency_id: string | null;
  consumer_asset_id: string;
  owner_id: string;
  match_type: MatchType;
  target_label: string;
}

export interface AuditEvent {
  id: number;
  proposal_id: string | null;
  actor_id: string | null;
  event_type: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface Notification {
  id: string;
  proposal_id: string | null;
  message: string;
  read_at: string | null;
  created_at: string;
}

/** One row returned by impact_for_target() joined with asset and owner names. */
export interface ImpactRow {
  dependency_id: string;
  consumer_asset_id: string;
  owner_id: string;
  match_type: MatchType;
  target_label: string;
  asset_name: string;
  asset_type: AssetType;
  owner_name: string;
}

export interface DraftInput {
  title: string;
  target_field_id: string;
  target_value_id: string | null;
  change_type: ChangeType;
  current_definition: string;
  proposed_definition: string;
  reason: string;
  proposed_implementation_date: string;
  approval_deadline: string;
  implementation_notes: string;
  proposed_name: string;
  proposed_data_type: string;
}

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

export const COVERAGE_NOTE =
  "Impact is based only on registered dependencies. Reports or dashboards nobody has registered cannot be detected, so coverage may be incomplete.";

export function approvalsOutstanding(requests: Pick<ApprovalRequest, "status">[]): number {
  return requests.filter((r) => r.status !== "approved").length;
}

export function statusLabel(status: ProposalStatus, outstanding = 0): string {
  switch (status) {
    case "pending_approval":
      return `On hold: ${outstanding} approval${outstanding === 1 ? "" : "s"} outstanding`;
    case "blocked":
      return "Blocked";
    case "approved":
      return "Approved";
    case "expired":
      return "Expired";
    case "implemented":
      return "Implemented";
    case "cancelled":
      return "Cancelled";
    default:
      return "Draft";
  }
}

export const APPROVAL_LABELS: Record<ApprovalStatus, string> = {
  pending: "Awaiting decision",
  approved: "Approved",
  objected: "Objected",
  time_requested: "Requested more time",
};
