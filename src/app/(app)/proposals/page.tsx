import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PROPOSAL_SELECT, outstandingOf, targetLabel, type ProposalRow } from "@/lib/queries";
import { CHANGE_TYPE_LABELS } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { StatusBadge } from "@/components/badges";
import { EmptyState, PageHeader, fmtDate } from "@/components/ui-bits";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const FILTERS = [
  ["", "All"],
  ["pending_approval", "On hold"],
  ["blocked", "Blocked"],
  ["approved", "Approved"],
  ["expired", "Expired"],
  ["implemented", "Implemented"],
  ["draft", "My drafts"],
] as const;

export default async function ProposalsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { supabase, me } = await requireUser();
  const { status } = await searchParams;

  let q = supabase
    .from("change_proposals")
    .select(PROPOSAL_SELECT)
    .or(`status.neq.draft,proposer_id.eq.${me.id}`)
    .order("updated_at", { ascending: false });
  if (status) q = q.eq("status", status);
  const { data } = await q;
  const rows = (data ?? []) as unknown as ProposalRow[];

  return (
    <>
      <PageHeader
        title="Change proposals"
        actions={
          me.role === "data_owner" ? (
            <Link href="/proposals/new" className={buttonVariants()}>
              New change proposal
            </Link>
          ) : undefined
        }
      />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2 text-sm">
        {FILTERS.map(([value, label]) => (
          <Link
            key={value}
            href={value ? `/proposals?status=${value}` : "/proposals"}
            aria-current={(status ?? "") === value ? "page" : undefined}
            className={`rounded-full border px-3 py-1 ${(status ?? "") === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState title="No proposals here yet" hint="Start one to see who would be affected before anything changes." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Proposal</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Proposer</TableHead>
                <TableHead>Deadline</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link href={`/proposals/${p.id}`} className="font-medium hover:underline">
                      {p.title || "(untitled draft)"}
                    </Link>
                    <div className="text-xs text-muted-foreground">{CHANGE_TYPE_LABELS[p.change_type]}</div>
                  </TableCell>
                  <TableCell className="text-xs">{targetLabel(p)}</TableCell>
                  <TableCell>{p.proposer?.display_name}</TableCell>
                  <TableCell>{fmtDate(p.approval_deadline)}</TableCell>
                  <TableCell>
                    <StatusBadge status={p.status} outstanding={outstandingOf(p)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
