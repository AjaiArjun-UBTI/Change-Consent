import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldCheck, Lock } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PROPOSAL_SELECT, describeEvent, outstandingOf, proposalSentence, recentAudit, targetLabel, type AuditRow, type ProposalRow } from "@/lib/queries";
import { CHANGE_TYPE_LABELS, type ApprovalRequest, type ApprovalStatus, type ChangeImpact } from "@/lib/types";
import { ApprovalBadge, MatchBadge, StatusBadge } from "@/components/badges";
import { DecisionPanel } from "@/components/decision-panel";
import { ProposerActions, type TimeRequest } from "@/components/proposer-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CoverageNote, EmptyState, fmtDate, fmtDateTime } from "@/components/ui-bits";

type RequestRow = ApprovalRequest & { approver: { display_name: string; role_title: string } | null };
type ImpactRowDb = ChangeImpact & {
  asset: { name: string; type: string } | null;
  owner: { display_name: string } | null;
};

const SEGMENT: Record<ApprovalStatus, string> = {
  approved: "bg-[#15803d]",
  objected: "bg-[#b91c1c]",
  time_requested: "bg-[#d97706]",
  pending: "bg-[#d5d8d2]",
};
const EDGE: Record<ApprovalStatus, { stroke: string; dash?: string }> = {
  approved: { stroke: "#15803d" },
  objected: { stroke: "#b91c1c" },
  time_requested: { stroke: "#b45309" },
  pending: { stroke: "#6b7280", dash: "6 6" },
};
const NODE_BORDER: Record<ApprovalStatus, string> = {
  approved: "#cfe3d5",
  objected: "#f1c4c4",
  time_requested: "#f2d9a6",
  pending: "#d5d8d2",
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

  const isProposer = p.proposer_id === me.id;
  const myRequest = requests.find((r) => r.approver_id === me.id);
  const open = p.status === "pending_approval" || p.status === "blocked";
  const approvedCount = requests.filter((r) => r.status === "approved").length;
  const authorised = p.status === "approved" || p.status === "implemented";
  const statusOf = (ownerId: string): ApprovalStatus => requests.find((r) => r.approver_id === ownerId)?.status ?? "pending";
  const timeRequests: TimeRequest[] = requests
    .filter((r) => r.status === "time_requested")
    .map((r) => ({
      approverId: r.approver_id,
      approverName: r.approver?.display_name ?? "An approver",
      reason: r.reason,
      suggested: r.suggested_deadline,
    }));
  const showResponsePanel = (isProposer && (open || p.status === "approved" || p.status === "expired" || p.status === "draft")) || (myRequest && open);

  return (
    <>
      <div className="mb-5 space-y-2.5">
        <div className="text-[13px] text-muted-foreground">
          <Link href="/proposals" className="hover:underline">
            Changes
          </Link>{" "}
          / {CHANGE_TYPE_LABELS[p.change_type]}
        </div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{p.title || "(untitled draft)"}</h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusBadge status={p.status} outstanding={outstandingOf(p)} />
          <span className="rounded-md bg-[#e6e8e3] px-2 py-1 font-mono text-[12.5px] text-[#2b323d]">{targetLabel(p)}</span>
          <span className="text-[13px] text-muted-foreground">
            Proposed by {p.proposer?.display_name} · {fmtDateTime(p.created_at)} · v{p.version}
          </span>
          <Link href={`/explorer?proposal=${p.id}`} className="rounded-md border px-2.5 py-1 text-[13px] font-medium text-[#0b4b53] hover:bg-muted">
            See on the map
          </Link>
        </div>
      </div>

      <Card>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap gap-x-11 gap-y-5">
            <Fact label="Change type" value={CHANGE_TYPE_LABELS[p.change_type]} />
            <Fact label="What will change" value={proposalSentence(p)} mono />
            <Fact label="Approval deadline" value={fmtDate(p.approval_deadline)} />
            <Fact label="Implement by" value={fmtDate(p.proposed_implementation_date)} />
            <div className="min-w-56 flex-1 space-y-1">
              <div className="text-xs text-muted-foreground">Reason</div>
              <div className="text-sm">{p.reason || "—"}</div>
            </div>
          </div>
          {p.status !== "draft" && (
            <div className="flex flex-wrap items-center gap-x-7 gap-y-4 border-t pt-4">
              <div className="min-w-64 flex-1 space-y-2">
                <div className="flex justify-between text-[13px]">
                  <span className="font-medium">Approvals</span>
                  <span className="text-muted-foreground">
                    {approvedCount} of {requests.length} approved
                  </span>
                </div>
                <div className="flex gap-1.5">
                  {requests.map((r) => (
                    <span key={r.id} className={`h-2 flex-1 rounded ${SEGMENT[r.status]}`} />
                  ))}
                </div>
              </div>
              <div className="flex min-w-80 flex-[2] items-start gap-2.5 text-[13px] leading-relaxed text-[#3f4652]">
                {authorised ? <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-[#15803d]" aria-hidden="true" /> : <Lock className="mt-0.5 size-[18px] shrink-0 text-[#b45309]" aria-hidden="true" />}
                <span>
                  {authorised ? (
                    <>
                      <strong className="font-semibold text-foreground">Authorised.</strong> Every stakeholder approved this change.
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-foreground">Not authorised.</strong> Ripple marks this change Approved only when all {requests.length} stakeholders approve. A passed deadline does not authorise it.
                    </>
                  )}
                </span>
              </div>
            </div>
          )}
          {p.implementation_notes && (
            <div className="space-y-1 border-t pt-4">
              <div className="text-xs text-muted-foreground">Implementation notes</div>
              <div className="whitespace-pre-wrap text-sm">{p.implementation_notes}</div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                <CardTitle className="text-base font-semibold">Blast radius</CardTitle>
                <span className="text-[13px] text-muted-foreground">
                  {impacts.length} dependencies · {requests.length} stakeholders · based on registered dependencies only
                </span>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {p.status === "draft" ? (
                <EmptyState title="Impact is recorded when you submit" hint="Open the draft to see the live impact analysis." />
              ) : impacts.length === 0 ? (
                <EmptyState title="No registered dependencies were affected" hint="Coverage may be incomplete: only registered dependencies can be detected." />
              ) : (
                <BlastRadius p={p} impacts={impacts} statusOf={statusOf} />
              )}
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-muted-foreground">
                <Legend color="#15803d" label="Approved" />
                <Legend color="#b91c1c" label="Objected" />
                <Legend color="#b45309" label="More time requested" />
                <Legend color="#6b7280" label="Awaiting response" dashed />
              </div>
              {p.status !== "draft" && <p className="text-xs text-muted-foreground">Snapshot taken at submit; later edits to dependencies do not change it.</p>}
              <CoverageNote />
            </CardContent>
          </Card>

          {p.status !== "draft" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-semibold">Stakeholder decisions</CardTitle>
              </CardHeader>
              <CardContent>
                {requests.length === 0 ? (
                  <EmptyState title="No approvals were required" hint="No one other than the proposer owns an impacted asset. Coverage may be incomplete." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 pr-3 font-medium">Stakeholder</th>
                          <th className="px-3 py-2 font-medium">Depends on</th>
                          <th className="px-3 py-2 font-medium">How it uses the data</th>
                          <th className="py-2 pl-3 font-medium">Decision</th>
                        </tr>
                      </thead>
                      <tbody>
                        {requests.map((r) => {
                          const mine = impacts.filter((i) => i.owner_id === r.approver_id);
                          return (
                            <tr key={r.id} className="border-b border-[#eef0ec] last:border-0">
                              <td className="py-3 pr-3 align-top">
                                <div className="font-medium">{r.approver?.display_name}</div>
                                <div className="text-xs text-muted-foreground">{r.approver?.role_title}</div>
                              </td>
                              <td className="px-3 py-3 align-top">{mine.map((i) => i.asset?.name).join(", ") || "—"}</td>
                              <td className="px-3 py-3 align-top">
                                <div className="flex flex-col items-start gap-1">
                                  {mine.map((i) => (
                                    <MatchBadge key={i.id} match={i.match_type} />
                                  ))}
                                </div>
                              </td>
                              <td className="py-3 pl-3 align-top">
                                <ApprovalBadge status={r.status} />
                                <div className="mt-1 text-xs text-muted-foreground">
                                  {r.decided_at ? fmtDateTime(r.decided_at) : "Notified"}
                                  {r.status === "time_requested" && r.suggested_deadline ? ` · until ${fmtDate(r.suggested_deadline)}` : ""}
                                </div>
                                {r.reason && <div className="mt-1 max-w-56 text-xs italic text-[#3f4652]">“{r.reason}”</div>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          {showResponsePanel && (
            <section className="space-y-3 rounded-[14px] border border-[#f2d9a6] bg-[#fffbeb] p-5">
              <h2 className="text-[15px] font-semibold">{isProposer ? "Your actions" : "Your response"}</h2>
              {isProposer && <ProposerActions proposal={p} timeRequests={timeRequests} />}
              {myRequest && open && (
                <div>
                  <p className="mb-2 text-sm font-medium">Your decision: {myRequest.status === "pending" ? "needed" : <ApprovalBadge status={myRequest.status} />}</p>
                  <DecisionPanel proposalId={p.id} current={myRequest.status} currentReason={myRequest.reason} idPrefix="detail" />
                </div>
              )}
            </section>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold">Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ol>
                {events.map((e, n) => (
                  <li key={e.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className="mt-1.5 size-2.5 rounded-full" style={{ background: dotColor(e) }} />
                      {n < events.length - 1 && <span className="w-0.5 flex-1 bg-border" />}
                    </div>
                    <div className="pb-4 text-sm leading-snug">
                      <div className="font-medium">
                        {e.actor?.display_name ?? "System"} · {e.event_type}
                      </div>
                      <div className="text-[12.5px] text-muted-foreground">
                        {fmtDateTime(e.created_at)}
                        {describeEvent(e) ? ` · ${describeEvent(e)}` : ""}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
              <Link href={`/audit?proposal=${p.id}`} className="inline-block text-xs text-muted-foreground underline">
                Open in Audit History
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function dotColor(e: AuditRow) {
  const to = (e.details as Record<string, unknown>)?.to;
  if (e.event_type === "Approval decision") {
    if (to === "approved") return "#15803d";
    if (to === "objected") return "#b91c1c";
    if (to === "time_requested") return "#b45309";
  }
  if (e.event_type === "Draft created") return "#8a93a0";
  return "#0f6b75";
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={mono ? "font-mono text-[13px] font-medium" : "text-sm font-medium"}>{value || "—"}</div>
    </div>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="w-[18px]" style={dashed ? { borderTop: `3px dashed ${color}` } : { height: 3, background: color }} />
      {label}
    </span>
  );
}

function BlastRadius({ p, impacts, statusOf }: { p: ProposalRow; impacts: ImpactRowDb[]; statusOf: (ownerId: string) => ApprovalStatus }) {
  const NODE_H = 92;
  const GAP = 30;
  const height = impacts.length * NODE_H + (impacts.length - 1) * GAP;
  const mid = height / 2;
  const ys = impacts.map((_, i) => i * (NODE_H + GAP) + NODE_H / 2);
  const target = targetLabel(p).split(".");
  return (
    <div className="overflow-x-auto">
      <div className="relative min-w-[600px]" style={{ height }}>
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full">
          {impacts.map((i, n) => {
            const edge = EDGE[statusOf(i.owner_id)];
            const d = ys[n] === mid ? `M28 ${mid} L58 ${mid}` : `M28 ${mid} C43 ${mid} 43 ${ys[n]} 58 ${ys[n]}`;
            return <path key={i.id} d={d} fill="none" stroke={edge.stroke} strokeWidth="2.5" strokeDasharray={edge.dash} vectorEffect="non-scaling-stroke" />;
          })}
        </svg>
        <div
          className="absolute left-0 flex w-[28%] flex-col justify-center gap-0.5 rounded-[14px] bg-primary px-3.5 py-3 text-white"
          style={{ top: mid - NODE_H / 2, height: NODE_H, boxShadow: "0 0 0 8px rgba(15,107,117,.14), 0 0 0 18px rgba(15,107,117,.07)" }}
        >
          <span className="text-xs opacity-90">{target.slice(0, 2).join(".")}</span>
          <span className="truncate font-mono text-[13.5px] font-medium">{p.field?.name}</span>
          <span className="truncate text-[12.5px]">{p.current_definition} → {p.proposed_definition}</span>
        </div>
        {impacts.map((i, n) => {
          const st = statusOf(i.owner_id);
          return (
            <div
              key={i.id}
              className="absolute left-[58%] flex w-[42%] flex-col justify-between rounded-xl border bg-white px-3.5 py-3"
              style={{ top: ys[n] - NODE_H / 2, height: NODE_H, borderColor: NODE_BORDER[st] }}
            >
              <span className="truncate font-semibold">{i.asset?.name}</span>
              <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
                {i.owner?.display_name}
                <ApprovalBadge status={st} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
