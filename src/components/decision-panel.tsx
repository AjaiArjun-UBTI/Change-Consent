"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { decideApproval } from "@/lib/actions";
import type { ApprovalStatus } from "@/lib/types";
import { ActionButton } from "@/components/action-button";

const todayStr = () => new Date().toLocaleDateString("en-CA");

/** Approver controls: approve, object (reason required), or request more time (reason + date). */
export function DecisionPanel({
  proposalId,
  current,
  currentReason,
  idPrefix = "d",
}: {
  proposalId: string;
  current: ApprovalStatus;
  currentReason?: string | null;
  idPrefix?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"object" | "time" | null>(null);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const submit = (decision: "objected" | "time_requested") =>
    start(async () => {
      setError(null);
      const res = await decideApproval(proposalId, decision, reason, decision === "time_requested" ? date : null);
      if (!res.ok) setError(res.error);
      else {
        setMode(null);
        setReason("");
        router.refresh();
      }
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton run={() => decideApproval(proposalId, "approved", "", null)} variant={current === "approved" ? "secondary" : "default"}>
          {current === "approved" ? "Approved ✓" : "Approve"}
        </ActionButton>
        <Button type="button" variant="outline" onClick={() => setMode(mode === "object" ? null : "object")}>
          {current === "objected" ? "Update objection" : "Object"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setMode(mode === "time" ? null : "time")}>
          Request more time
        </Button>
      </div>
      {current !== "pending" && currentReason && <p className="text-xs text-muted-foreground">Your reason: {currentReason}</p>}
      {mode && (
        <div className="space-y-3 rounded-lg border p-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-reason`}>{mode === "object" ? "Why do you object?" : "Why do you need more time?"}</Label>
            <Textarea id={`${idPrefix}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {mode === "time" && (
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-date`}>Suggested new deadline</Label>
              <Input id={`${idPrefix}-date`} type="date" min={todayStr()} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-48" />
            </div>
          )}
          <Button
            type="button"
            disabled={pending || !reason.trim() || (mode === "time" && !date)}
            onClick={() => submit(mode === "object" ? "objected" : "time_requested")}
          >
            {pending ? "Sending…" : mode === "object" ? "Submit objection" : "Send request"}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
