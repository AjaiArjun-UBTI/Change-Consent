import Link from "next/link";
import { CHANGE_TYPE_LABELS, type ChangeType } from "@/lib/types";
import { RequestActions } from "@/components/request-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDateTime } from "@/components/ui-bits";

export type RequestRow = {
  id: string;
  title: string;
  details: string;
  reason: string;
  status: "open" | "converted" | "declined";
  change_type: ChangeType;
  proposal_id: string | null;
  decline_reason: string | null;
  created_at: string;
  requester: { display_name: string } | null;
  field: { name: string; asset: { name: string; schema_name: string | null } | null } | null;
};

export const REQUEST_SELECT =
  "id, title, details, reason, status, change_type, proposal_id, decline_reason, created_at, " +
  "requester:profiles!requester_id(display_name), field:asset_fields!target_field_id(name, asset:data_assets(name, schema_name))";

export function RequestCard({ r, owner }: { r: RequestRow; owner: boolean }) {
  const target = [r.field?.asset?.schema_name, r.field?.asset?.name, r.field?.name].filter(Boolean).join(".");
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{r.title}</CardTitle>
            <CardDescription>
              {CHANGE_TYPE_LABELS[r.change_type]} · <span className="font-mono text-xs">{target}</span> · from {r.requester?.display_name} · {fmtDateTime(r.created_at)}
            </CardDescription>
          </div>
          <Badge variant={r.status === "open" ? "secondary" : "outline"}>
            {r.status === "open" ? "Open" : r.status === "converted" ? "Turned into a proposal" : "Declined"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {r.details && (
          <p>
            <span className="text-muted-foreground">Needs:</span> {r.details}
          </p>
        )}
        <p>
          <span className="text-muted-foreground">Why:</span> {r.reason}
        </p>
        {r.status === "declined" && r.decline_reason && (
          <p>
            <span className="text-muted-foreground">Declined because:</span> {r.decline_reason}
          </p>
        )}
        {r.status === "converted" && r.proposal_id && (
          <Link href={owner ? `/proposals/new?draft=${r.proposal_id}` : "/proposals"} className="text-[#0b4b53] underline">
            {owner ? "Continue the draft" : "See changes"}
          </Link>
        )}
        {owner && r.status === "open" && <RequestActions id={r.id} />}
      </CardContent>
    </Card>
  );
}
