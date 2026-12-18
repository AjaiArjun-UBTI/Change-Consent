"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton } from "@/components/action-button";
import { fmtDate, selectClass } from "@/components/ui-bits";
import { cancelProposal, extendDeadline, markImplemented, resolveTimeRequest, reviseProposal } from "@/lib/actions";
import { DATA_TYPES, type ChangeProposal } from "@/lib/types";

export interface TimeRequest {
  approverId: string;
  approverName: string;
  reason: string | null;
  suggested: string | null;
}

const todayStr = () => new Date().toLocaleDateString("en-CA");

/** Everything the proposer can do, per state. The database enforces the same rules. */
export function ProposerActions({ proposal, timeRequests }: { proposal: ChangeProposal; timeRequests: TimeRequest[] }) {
  const { status, id } = proposal;
  const canCancel = ["draft", "pending_approval", "blocked", "expired"].includes(status);
  const open = status === "pending_approval" || status === "blocked";

  return (
    <div className="space-y-5">
      {status === "draft" && (
        <div className="flex gap-2">
          <Link href={`/proposals/new?draft=${id}`} className={buttonVariants()}>
            Continue editing and submit
          </Link>
        </div>
      )}

      {open &&
        timeRequests.map((t) => (
          <div key={t.approverId} className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-500/10">
            <p>
              <strong>{t.approverName}</strong> asked for more time{t.suggested ? ` (until ${fmtDate(t.suggested)})` : ""}
              {t.reason ? `: “${t.reason}”` : ""}. Until you resolve it, it counts as an outstanding approval.
            </p>
            <div className="flex gap-2">
              <ActionButton run={() => resolveTimeRequest(id, t.approverId, true)}>Accept extension</ActionButton>
              <ActionButton variant="outline" run={() => resolveTimeRequest(id, t.approverId, false)}>
                Decline
              </ActionButton>
            </div>
            <p className="text-xs text-muted-foreground">Either way their request returns to pending and they then approve or object.</p>
          </div>
        ))}

      {status === "blocked" && <ReviseForm proposal={proposal} />}
      {status === "expired" && <ExtendForm proposal={proposal} />}

      {status === "approved" && (
        <div className="space-y-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm dark:bg-emerald-500/10">
          <p>All stakeholders approved. Make the real change in the database, then confirm it here so the approval window closes.</p>
          <ActionButton run={() => markImplemented(id)}>Mark as implemented</ActionButton>
        </div>
      )}

      {canCancel && (
        <ActionButton variant="destructive" confirmText="Cancel this proposal? This cannot be undone." run={() => cancelProposal(id)}>
          Cancel proposal
        </ActionButton>
      )}
    </div>
  );
}

function ReviseForm({ proposal }: { proposal: ChangeProposal }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({
    title: proposal.title,
    current_definition: proposal.current_definition,
    proposed_definition: proposal.proposed_definition,
    reason: proposal.reason,
    approval_deadline: proposal.approval_deadline ?? "",
    proposed_implementation_date: proposal.proposed_implementation_date ?? "",
    implementation_notes: proposal.implementation_notes,
    proposed_name: proposal.proposed_name ?? "",
    proposed_data_type: proposal.proposed_data_type ?? "",
  });
  const up = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Revise this proposal (resets every decision to pending)</summary>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setError(null);
            const res = await reviseProposal(proposal.id, f);
            if (!res.ok) setError(res.error);
            else router.refresh();
          });
        }}
      >
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="rv-title">Title</Label>
          <Input id="rv-title" value={f.title} onChange={(e) => up("title", e.target.value)} />
        </div>
        {(proposal.change_type === "rename_field" || proposal.change_type === "rename_value") && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rv-name">New name</Label>
            <Input id="rv-name" value={f.proposed_name} onChange={(e) => up("proposed_name", e.target.value)} />
          </div>
        )}
        {proposal.change_type === "change_data_type" && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rv-dtype">New data type</Label>
            <select id="rv-dtype" className={selectClass} value={f.proposed_data_type} onChange={(e) => up("proposed_data_type", e.target.value)}>
              <option value="">Choose…</option>
              {DATA_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        )}
        {(proposal.change_type === "modify_calculation" || proposal.change_type === "remove_field") && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rv-prop">Describe the change</Label>
            <Input id="rv-prop" value={f.proposed_definition} onChange={(e) => up("proposed_definition", e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="rv-reason">Reason</Label>
          <Textarea id="rv-reason" value={f.reason} onChange={(e) => up("reason", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rv-dl">Approval deadline</Label>
          <Input id="rv-dl" type="date" min={todayStr()} value={f.approval_deadline} onChange={(e) => up("approval_deadline", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rv-impl">Implement by</Label>
          <Input id="rv-impl" type="date" min={f.approval_deadline || todayStr()} value={f.proposed_implementation_date} onChange={(e) => up("proposed_implementation_date", e.target.value)} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="rv-notes">Implementation notes</Label>
          <Textarea id="rv-notes" value={f.implementation_notes} onChange={(e) => up("implementation_notes", e.target.value)} />
        </div>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Submitting…" : "Submit revision"}
          </Button>
          {error && (
            <span role="alert" className="text-sm text-destructive">
              {error}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          The target and change type cannot change in a revision. Start a new proposal if the target is different.
        </p>
      </form>
    </details>
  );
}

function ExtendForm({ proposal }: { proposal: ChangeProposal }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [deadline, setDeadline] = useState("");
  const [impl, setImpl] = useState("");

  return (
    <form
      className="space-y-3 rounded-lg border border-orange-300 bg-orange-50 p-3 dark:bg-orange-500/10"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await extendDeadline(proposal.id, deadline, impl || null);
          if (!res.ok) setError(res.error);
          else router.refresh();
        });
      }}
    >
      <p className="text-sm">The approval deadline passed with approvals missing. A passed deadline never authorises a change. Extend it to resume collecting approvals.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="ex-dl">New approval deadline</Label>
          <Input id="ex-dl" type="date" required min={todayStr()} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ex-impl">Implement by (optional)</Label>
          <Input id="ex-impl" type="date" min={deadline || todayStr()} value={impl} onChange={(e) => setImpl(e.target.value)} />
        </div>
        <Button type="submit" disabled={pending || !deadline}>
          {pending ? "Extending…" : "Extend deadline"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
