import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { statusLabel, APPROVAL_LABELS, type ApprovalStatus, type MatchType, type ProposalStatus } from "@/lib/types";

const AMBER = "bg-[#fef3c7] text-[#92400e]";
const GREEN = "bg-[#dcfce7] text-[#14532d]";
const RED = "bg-[#fee2e2] text-[#991b1b]";
const GREY = "bg-[#eceef1] text-[#3f4652]";
const TEAL = "bg-[#e4f1f2] text-[#0b4b53]";

const STATUS_STYLES: Record<ProposalStatus, string> = {
  draft: GREY,
  pending_approval: AMBER,
  blocked: RED,
  approved: GREEN,
  expired: "bg-[#ffedd5] text-[#9a3412]",
  implemented: TEAL,
  cancelled: `${GREY} line-through`,
};

export function StatusBadge({ status, outstanding = 0 }: { status: ProposalStatus; outstanding?: number }) {
  return (
    <Badge variant="secondary" className={cn("h-6 px-3", STATUS_STYLES[status])}>
      {statusLabel(status, outstanding)}
    </Badge>
  );
}

const APPROVAL_STYLES: Record<ApprovalStatus, string> = {
  pending: GREY,
  approved: GREEN,
  objected: RED,
  time_requested: AMBER,
};

export function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  return (
    <Badge variant="secondary" className={APPROVAL_STYLES[status]}>
      {APPROVAL_LABELS[status]}
    </Badge>
  );
}

export function MatchBadge({ match }: { match: MatchType }) {
  return match === "exact" ? (
    <Badge variant="secondary" className={TEAL}>
      Uses this value
    </Badge>
  ) : match === "table" ? (
    <Badge variant="secondary" className={GREY}>
      Uses this whole table
    </Badge>
  ) : (
    <Badge variant="secondary" className={GREY}>
      Uses this column
    </Badge>
  );
}
