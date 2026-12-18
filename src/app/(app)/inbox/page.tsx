import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PROPOSAL_SELECT, outstandingOf, proposalSentence, targetLabel, type ProposalRow } from "@/lib/queries";
import { CHANGE_TYPE_LABELS, type ApprovalRequest } from "@/lib/types";
import { ApprovalBadge, MatchBadge, StatusBadge } from "@/components/badges";
import { DecisionPanel } from "@/components/decision-panel";
import { RequestCard, REQUEST_SELECT, type RequestRow } from "@/components/request-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader, fmtDate } from "@/components/ui-bits";

type InboxRow = ApprovalRequest & { proposal: ProposalRow };

export default async function InboxPage() {
  const { supabase, me } = await requireUser();

  const { data } = await supabase
    .from("approval_requests")
    .select(`*, proposal:change_proposals!proposal_id(${PROPOSAL_SELECT})`)
    .eq("approver_id", me.id)
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as unknown as InboxRow[];
  const open = rows.filter((r) => ["pending_approval", "blocked"].includes(r.proposal.status));
  const closed = rows.filter((r) => !["pending_approval", "blocked"].includes(r.proposal.status));

  const { data: impactData } = open.length
    ? await supabase
        .from("change_impacts")
        .select("proposal_id, match_type, target_label, asset:data_assets!consumer_asset_id(name)")
        .eq("owner_id", me.id)
        .in("proposal_id", open.map((r) => r.proposal_id))
    : { data: [] };
  const impacts = (impactData ?? []) as unknown as {
    proposal_id: string;
    match_type: "exact" | "broad" | "table";
    target_label: string;
    asset: { name: string } | null;
  }[];

  const isOwner = me.role === "data_owner";
  const { data: reqData } = isOwner
    ? await supabase.from("change_requests").select(REQUEST_SELECT).eq("status", "open").order("created_at", { ascending: false })
    : { data: [] };
  const requests = (reqData ?? []) as unknown as RequestRow[];

  return (
    <>
      <PageHeader title="Approval Inbox" description="Changes that affect assets you own (reports, dashboards, scripts or tables you watch). You can change your decision until the proposal is approved." />

      {requests.length > 0 && (
        <section aria-labelledby="requests-h" className="mb-8 space-y-4">
          <h2 id="requests-h" className="text-lg font-medium">
            Change requests ({requests.length})
          </h2>
          {requests.map((r) => (
            <RequestCard key={r.id} r={r} owner />
          ))}
        </section>
      )}

      {open.length === 0 && requests.length === 0 && <EmptyState title="Nothing is waiting on you" hint="You will be notified when a change affects something you have registered." />}
      <div className="space-y-4">
        {open.map((r) => {
          const p = r.proposal;
          const mine = impacts.filter((i) => i.proposal_id === p.id);
          return (
            <Card key={r.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle>
                      <Link href={`/proposals/${p.id}`} className="hover:underline">
                        {p.title}
                      </Link>
                    </CardTitle>
                    <CardDescription>
                      {CHANGE_TYPE_LABELS[p.change_type]} · {targetLabel(p)} · from {p.proposer?.display_name} · respond by {fmtDate(p.approval_deadline)}
                    </CardDescription>
                  </div>
                  <StatusBadge status={p.status} outstanding={outstandingOf(p)} />
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm">
                  <span className="text-muted-foreground">Change:</span> {proposalSentence(p)}
                </p>
                <p className="text-sm">
                  <span className="text-muted-foreground">Reason:</span> {p.reason}
                </p>
                <div>
                  <div className="mb-1 text-xs font-medium text-muted-foreground">Your affected assets</div>
                  <ul className="space-y-1 text-sm">
                    {mine.map((i, n) => (
                      <li key={n} className="flex flex-wrap items-center gap-2">
                        {i.asset?.name} <MatchBadge match={i.match_type} />
                        <span className="text-xs text-muted-foreground">{i.target_label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  Your decision: <ApprovalBadge status={r.status} />
                  {r.status === "time_requested" && r.suggested_deadline && <span className="text-xs text-muted-foreground">until {fmtDate(r.suggested_deadline)}; waiting for the proposer</span>}
                </div>
                <DecisionPanel proposalId={p.id} current={r.status} currentReason={r.reason} idPrefix={`inbox-${p.id}`} />
              </CardContent>
            </Card>
          );
        })}
      </div>

      {closed.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg font-medium">Closed</h2>
          <ul className="divide-y rounded-lg border text-sm">
            {closed.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <Link href={`/proposals/${r.proposal.id}`} className="hover:underline">
                  {r.proposal.title}
                </Link>
                <span className="flex items-center gap-2">
                  <ApprovalBadge status={r.status} />
                  <StatusBadge status={r.proposal.status} outstanding={outstandingOf(r.proposal)} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
