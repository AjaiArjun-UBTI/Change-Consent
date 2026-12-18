import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PROPOSAL_SELECT, recentAudit, outstandingOf, targetLabel, type ProposalRow } from "@/lib/queries";
import { statusLabel } from "@/lib/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { StatusBadge } from "@/components/badges";
import { EmptyState, PageHeader, fmtDate, fmtDateTime } from "@/components/ui-bits";

export default async function OverviewPage() {
  const { supabase, me } = await requireUser();

  const [assets, active, blocked, mine, deadlines, activity, activeList] = await Promise.all([
    supabase.from("data_assets").select("id", { count: "exact", head: true }),
    supabase
      .from("change_proposals")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending_approval", "blocked", "approved"]),
    supabase.from("change_proposals").select("id", { count: "exact", head: true }).eq("status", "blocked"),
    supabase
      .from("approval_requests")
      .select("id, change_proposals!inner(status)", { count: "exact", head: true })
      .eq("approver_id", me.id)
      .eq("status", "pending")
      .in("change_proposals.status", ["pending_approval", "blocked"]),
    supabase
      .from("change_proposals")
      .select(PROPOSAL_SELECT)
      .in("status", ["pending_approval", "blocked"])
      .order("approval_deadline", { ascending: true })
      .limit(5),
    recentAudit(supabase, 6),
    supabase
      .from("change_proposals")
      .select(PROPOSAL_SELECT)
      .in("status", ["pending_approval", "blocked", "approved"])
      .order("approval_deadline", { ascending: true })
      .limit(8),
  ]);

  const upcoming = (deadlines.data ?? []) as unknown as ProposalRow[];
  const open = (activeList.data ?? []) as unknown as ProposalRow[];
  const isOwner = me.role === "data_owner";
  const stats = [
    { label: "Registered assets", value: assets.count ?? 0, sub: "Tables, reports, scripts and more", href: "/catalog", tone: "" },
    { label: "Active changes", value: active.count ?? 0, sub: `${open.filter((p) => p.status === "approved").length} ready to implement`, href: "/proposals", tone: "" },
    { label: "Awaiting my approval", value: mine.count ?? 0, sub: "Needs your response", href: "/inbox", tone: "" },
    { label: "Blocked", value: blocked.count ?? 0, sub: "Waiting on an objection or more time", href: "/proposals?status=blocked", tone: "text-destructive" },
  ];
  // Same page, different emphasis: business users see what awaits their approval first.
  if (!isOwner) stats.unshift(...stats.splice(2, 1));
  if (isOwner) open.sort((a, b) => Number(b.proposer_id === me.id) - Number(a.proposer_id === me.id));

  return (
    <>
      <PageHeader
        title="Overview"
        description={`${active.count ?? 0} changes in flight. ${blocked.count ?? 0} on hold.`}
        actions={
          isOwner ? (
            <Link href="/proposals/new" className={buttonVariants()}>
              New change
            </Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="rounded-[14px] border bg-card px-5 py-4 transition-colors hover:bg-muted/40">
            <div className="text-[13px] text-muted-foreground">{s.label}</div>
            <div className={`text-[32px] font-semibold leading-tight tabular-nums ${s.tone}`}>{s.value}</div>
            <div className="text-[12.5px] text-muted-foreground">{s.sub}</div>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Active changes</CardTitle>
          </CardHeader>
          <CardContent>
            {open.length === 0 ? (
              <EmptyState title="No changes in flight" />
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Change</th>
                    <th className="px-3 py-2 font-medium">Target</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="py-2 pl-3 font-medium">Deadline</th>
                  </tr>
                </thead>
                <tbody>
                  {open.map((p) => (
                    <tr key={p.id} className="border-b border-[#eef0ec] last:border-0">
                      <td className="py-3 pr-3 align-top">
                        <Link href={`/proposals/${p.id}`} className="font-medium text-[#0b4b53] hover:underline">
                          {p.title}
                        </Link>
                        <div className="text-xs text-muted-foreground">{p.proposer?.display_name}</div>
                      </td>
                      <td className="px-3 py-3 align-top font-mono text-xs">{targetLabel(p)}</td>
                      <td className="px-3 py-3 align-top">
                        <StatusBadge status={p.status} outstanding={outstandingOf(p)} />
                      </td>
                      <td className="py-3 pl-3 align-top">{fmtDate(p.approval_deadline)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming deadlines</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {upcoming.length === 0 && <EmptyState title="Nothing is waiting on approval" />}
              {upcoming.map((p) => {
                const d = new Date(`${(p.approval_deadline ?? "").slice(0, 10)}T00:00:00`);
                if (Number.isNaN(d.getTime())) return null;
                return (
                  <Link key={p.id} href={`/proposals/${p.id}`} className="flex items-center gap-3 text-sm">
                    <span
                      className={`w-11 shrink-0 rounded-lg py-1 text-center leading-tight ${p.status === "blocked" ? "bg-[#fee2e2] text-[#991b1b]" : "bg-[#eceef1] text-[#3f4652]"}`}
                    >
                      <span className="block text-[11px] font-medium uppercase">{d.toLocaleDateString(undefined, { month: "short" })}</span>
                      <span className="block text-[17px] font-semibold">{d.getDate()}</span>
                    </span>
                    <span className="min-w-0 leading-snug">
                      <span className="block truncate font-medium">{p.title}</span>
                      <span className="block text-[12.5px] text-muted-foreground">{statusLabel(p.status, outstandingOf(p))}</span>
                    </span>
                  </Link>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent activity</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5">
              {activity.length === 0 && <EmptyState title="No activity yet" />}
              {activity.map((e) => (
                <div key={e.id} className="text-sm leading-snug">
                  <span className="font-medium">{e.actor?.display_name ?? "System"}</span> {e.event_type.toLowerCase()}
                  {e.proposal ? ` · ${e.proposal.title}` : ""}
                  <div className="text-[12.5px] text-muted-foreground">{fmtDateTime(e.created_at)}</div>
                </div>
              ))}
              <Link href="/audit" className="text-xs text-muted-foreground underline">
                View full audit history
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
