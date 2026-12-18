import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PROPOSAL_SELECT, recentAudit, describeEvent, outstandingOf, type ProposalRow } from "@/lib/queries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { StatusBadge } from "@/components/badges";
import { EmptyState, PageHeader, fmtDate, fmtDateTime } from "@/components/ui-bits";

export default async function OverviewPage() {
  const { supabase, me } = await requireUser();

  const [assets, active, blocked, mine, deadlines, activity] = await Promise.all([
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
    recentAudit(supabase, 8),
  ]);

  const stats = [
    { label: "Registered assets", value: assets.count ?? 0, href: "/catalog" },
    { label: "Active proposals", value: active.count ?? 0, href: "/proposals" },
    { label: "Awaiting my approval", value: mine.count ?? 0, href: "/inbox" },
    { label: "Blocked changes", value: blocked.count ?? 0, href: "/proposals?status=blocked" },
  ];
  const upcoming = (deadlines.data ?? []) as unknown as ProposalRow[];

  return (
    <>
      <PageHeader
        title={`Welcome, ${me.display_name.split(" ")[0]}`}
        description="See who depends on your data, and what is waiting on whom."
        actions={
          <Link href="/proposals/new" className={buttonVariants()}>
            New change proposal
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="rounded-xl border p-4 transition-colors hover:bg-muted/50">
            <div className="text-3xl font-semibold tabular-nums">{s.value}</div>
            <div className="text-sm text-muted-foreground">{s.label}</div>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Upcoming deadlines</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {upcoming.length === 0 && <EmptyState title="No proposals are waiting on approval" />}
            {upcoming.map((p) => (
              <Link key={p.id} href={`/proposals/${p.id}`} className="flex items-center justify-between gap-3 text-sm hover:underline">
                <span className="min-w-0 truncate">{p.title}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-muted-foreground">{fmtDate(p.approval_deadline)}</span>
                  <StatusBadge status={p.status} outstanding={outstandingOf(p)} />
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {activity.length === 0 && <EmptyState title="No activity yet" />}
            {activity.map((e) => (
              <div key={e.id} className="text-sm">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{e.event_type}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{fmtDateTime(e.created_at)}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {e.actor?.display_name ?? "System"}
                  {e.proposal ? ` · ${e.proposal.title}` : ""}
                  {describeEvent(e) ? ` · ${describeEvent(e)}` : ""}
                </div>
              </div>
            ))}
            <Link href="/audit" className="text-xs text-muted-foreground underline">
              View full audit history
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
