import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { PROPOSAL_SELECT, describeEvent, outstandingOf, recentAudit, targetLabel, type ProposalRow } from "@/lib/queries";
import { CHANGE_TYPE_LABELS, type ApprovalRequest, type ChangeImpact } from "@/lib/types";
import { ApprovalBadge, MatchBadge, StatusBadge } from "@/components/badges";
import { DecisionPanel } from "@/components/decision-panel";
import { ProposerActions, type TimeRequest } from "@/components/proposer-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CoverageNote, EmptyState, PageHeader, fmtDate, fmtDateTime } from "@/components/ui-bits";

type RequestRow = ApprovalRequest & { approver: { display_name: string; role_title: string } | null };
type ImpactRowDb = ChangeImpact & {
  asset: { name: string; type: string } | null;
  owner: { display_name: string } | null;
};

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, me } = await requireUser();

  const { data } = await supabase.from("change_proposals").select(PROPOSAL_SELECT).eq("id", id).maybeSingle();
  const p = data as unknown as ProposalRow | null;
  if (!p || (p.status === "draft" && p.proposer_id !== me.id)) notFound();

  const [reqs, imps, events] = await Promise.all([
    supabase
      .from("approval_requests")
      .select("*, approver:profiles!approver_id(display_name, role_title)")
      .eq("proposal_id", id)
      .order("created_at"),
    supabase
      .from("change_impacts")
      .select("*, asset:data_assets!consumer_asset_id(name, type), owner:profiles!owner_id(display_name)")
      .eq("proposal_id", id),
    recentAudit(supabase, 200, id),
  ]);
  const requests = (reqs.data ?? []) as unknown as RequestRow[];
  const impacts = (imps.data ?? []) as unknown as ImpactRowDb[];
  const timeline = [...events].reverse();

  const isProposer = p.proposer_id === me.id;
  const myRequest = requests.find((r) => r.approver_id === me.id);
  const open = p.status === "pending_approval" || p.status === "blocked";
  const timeRequests: TimeRequest[] = requests
    .filter((r) => r.status === "time_requested")
    .map((r) => ({
      approverId: r.approver_id,
      approverName: r.approver?.display_name ?? "An approver",
      reason: r.reason,
      suggested: r.suggested_deadline,
    }));

  return (
    <>
      <PageHeader
        title={p.title || "(untitled draft)"}
        description={`${CHANGE_TYPE_LABELS[p.change_type]} · ${targetLabel(p)}`}
        actions={<StatusBadge status={p.status} outstanding={outstandingOf(p)} />}
      />

      {p.status === "blocked" && (
        <p role="status" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-500/10 dark:text-red-200">
          Blocked: at least one stakeholder objected. This change is not authorised.
        </p>
      )}
      {p.status === "pending_approval" && (
        <p role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          On hold: {outstandingOf(p)} approval(s) outstanding. The change is not authorised until every stakeholder approves.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Proposal</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info label="Proposed by" value={p.proposer?.display_name} />
              <Info label="Version" value={`v${p.version}`} />
              <Info label="Current definition" value={p.current_definition} />
              <Info label="Proposed definition" value={p.proposed_definition} />
              <Info label="Approval deadline" value={fmtDate(p.approval_deadline)} />
              <Info label="Implementation date" value={fmtDate(p.proposed_implementation_date)} />
              <div className="sm:col-span-2">
                <Info label="Reason" value={p.reason} />
              </div>
              {p.implementation_notes && (
                <div className="sm:col-span-2">
                  <Info label="Implementation notes" value={p.implementation_notes} />
                </div>
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {isProposer && <ProposerActions proposal={p} timeRequests={timeRequests} />}
            {myRequest && open && (
              <div>
                <p className="mb-2 text-sm font-medium">Your decision: {myRequest.status === "pending" ? "needed" : <ApprovalBadge status={myRequest.status} />}</p>
                <DecisionPanel proposalId={p.id} current={myRequest.status} currentReason={myRequest.reason} idPrefix="detail" />
              </div>
            )}
            {!isProposer && !(myRequest && open) && <p className="text-sm text-muted-foreground">Nothing for you to do on this proposal.</p>}
            {isProposer && ["implemented", "cancelled"].includes(p.status) && <p className="text-sm text-muted-foreground">This proposal is closed.</p>}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Affected assets</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {p.status === "draft" ? (
            <EmptyState title="Impact is recorded when you submit" hint="Open the draft to see the live impact analysis." />
          ) : impacts.length === 0 ? (
            <EmptyState title="No registered dependencies were affected" hint="Coverage may be incomplete: only registered dependencies can be detected." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Asset</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Depends on</TableHead>
                    <TableHead>Match</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {impacts.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>
                        <div className="font-medium">{i.asset?.name}</div>
                        <div className="text-xs text-muted-foreground">{i.asset?.type}</div>
                      </TableCell>
                      <TableCell>{i.owner?.display_name}</TableCell>
                      <TableCell className="text-xs">{i.target_label}</TableCell>
                      <TableCell>
                        <MatchBadge match={i.match_type} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {p.status !== "draft" && <p className="text-xs text-muted-foreground">Snapshot taken at submit; later edits to dependencies do not change it.</p>}
          <CoverageNote />
        </CardContent>
      </Card>

      {p.status !== "draft" && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Stakeholder decisions</CardTitle>
          </CardHeader>
          <CardContent>
            {requests.length === 0 ? (
              <EmptyState title="No approvals were required" hint="No one other than the proposer owns an impacted asset. Coverage may be incomplete." />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Stakeholder</TableHead>
                      <TableHead>Decision</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>When</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {requests.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <div className="font-medium">{r.approver?.display_name}</div>
                          <div className="text-xs text-muted-foreground">{r.approver?.role_title}</div>
                        </TableCell>
                        <TableCell>
                          <ApprovalBadge status={r.status} />
                          {r.status === "time_requested" && r.suggested_deadline && (
                            <div className="mt-1 text-xs text-muted-foreground">until {fmtDate(r.suggested_deadline)}</div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-xs whitespace-normal text-sm">{r.reason ?? "—"}</TableCell>
                        <TableCell className="text-xs">{r.decided_at ? fmtDateTime(r.decided_at) : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3 border-l pl-4">
            {timeline.map((e) => (
              <li key={e.id} className="text-sm">
                <div className="font-medium">{e.event_type}</div>
                <div className="text-xs text-muted-foreground">
                  {fmtDateTime(e.created_at)} · {e.actor?.display_name ?? "System"}
                  {describeEvent(e) ? ` · ${describeEvent(e)}` : ""}
                </div>
              </li>
            ))}
          </ol>
          <Link href={`/audit?proposal=${p.id}`} className="mt-3 inline-block text-xs text-muted-foreground underline">
            Open in Audit History
          </Link>
        </CardContent>
      </Card>
    </>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap">{value || "—"}</dd>
    </div>
  );
}
