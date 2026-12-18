import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { statusLabel, APPROVAL_LABELS, type ApprovalStatus, type MatchType, type ProposalStatus } from "@/lib/types";

const STATUS_STYLES: Record<ProposalStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  pending_approval: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  blocked: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  expired: "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300",
  implemented: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300",
  cancelled: "bg-muted text-muted-foreground line-through",
};

export function StatusBadge({ status, outstanding = 0 }: { status: ProposalStatus; outstanding?: number }) {
  return (
    <Badge variant="secondary" className={cn("h-6", STATUS_STYLES[status])}>
      {statusLabel(status, outstanding)}
    </Badge>
  );
}

const APPROVAL_STYLES: Record<ApprovalStatus, string> = {
  pending: "bg-muted text-muted-foreground",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  objected: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300",
  time_requested: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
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
    <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
      Exact match
    </Badge>
  ) : (
    <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
      Broad match
    </Badge>
  );
}
