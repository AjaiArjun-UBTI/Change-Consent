import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { describeEvent, recentAudit } from "@/lib/queries";
import { EmptyState, PageHeader, fmtDateTime, selectClass } from "@/components/ui-bits";

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ proposal?: string; type?: string }> }) {
  const { supabase } = await requireUser();
  const { proposal, type } = await searchParams;

  const [events, proposals] = await Promise.all([
    recentAudit(supabase, 500, proposal),
    supabase.from("change_proposals").select("id, title").neq("status", "draft").order("created_at", { ascending: false }),
  ]);
  const types = [...new Set(events.map((e) => e.event_type))].sort();
  // Chronological: oldest first.
  const shown = [...events].reverse().filter((e) => !type || e.event_type === type);

  return (
    <>
      <PageHeader title="Audit History" description="Every decision and state change, in order. Entries cannot be edited or deleted." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3" aria-label="Filter audit history">
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Proposal</span>
          <select name="proposal" defaultValue={proposal ?? ""} className={`${selectClass} min-w-64`}>
            <option value="">All activity</option>
            {(proposals.data ?? []).map((p) => (
              <option key={p.id as string} value={p.id as string}>
                {p.title as string}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Event</span>
          <select name="type" defaultValue={type ?? ""} className={`${selectClass} min-w-48`}>
            <option value="">All events</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-8 rounded-lg border px-3 text-sm hover:bg-muted">
          Filter
        </button>
        {(proposal || type) && (
          <Link href="/audit" className="text-sm text-muted-foreground underline">
            Clear
          </Link>
        )}
      </form>

      {shown.length === 0 ? (
        <EmptyState title="No matching events" />
      ) : (
        <ol className="space-y-3 border-l pl-4">
          {shown.map((e) => (
            <li key={e.id} className="text-sm">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-medium">{e.event_type}</span>
                <span className="text-xs text-muted-foreground">{fmtDateTime(e.created_at)}</span>
              </div>
              <div className="text-xs text-muted-foreground">
                {e.actor?.display_name ?? "System"}
                {e.proposal && (
                  <>
                    {" · "}
                    <Link href={`/proposals/${e.proposal_id}`} className="underline">
                      {e.proposal.title}
                    </Link>
                  </>
                )}
                {describeEvent(e) ? ` · ${describeEvent(e)}` : ""}
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
