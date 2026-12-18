"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { selectClass } from "@/components/ui-bits";
import { deleteDependency, setGuardMode, syncMetadata } from "@/lib/actions";

export function GuardControl({ mode, canEdit }: { mode: string; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <select
          aria-label="Guard mode"
          className={`${selectClass} max-w-xs`}
          value={mode}
          disabled={!canEdit || pending}
          onChange={(e) =>
            start(async () => {
              setError(null);
              const res = await setGuardMode(e.target.value);
              if (!res.ok) setError(res.error);
              else router.refresh();
            })
          }
        >
          <option value="off">Off</option>
          <option value="log">Log and notify (allow the change)</option>
          <option value="block">Block unapproved changes</option>
        </select>
        {!canEdit && <span className="text-xs text-muted-foreground">Only data owners can change this.</span>}
        {error && (
          <span role="alert" className="text-sm text-destructive">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

export function SyncButton() {
  const [summary, setSummary] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <ActionButton
        variant="outline"
        run={syncMetadata}
        onSuccess={(d) => {
          const r = d as { tables: number; fields: number; values: number; unapproved: { key: string }[] };
          setSummary(
            `Synced ${r.tables} table, ${r.fields} fields, ${r.values} values.` +
              (r.unapproved.length ? ` Unapproved change detected: ${r.unapproved.map((u) => u.key).join(", ")}` : ""),
          );
        }}
      >
        Sync metadata
      </ActionButton>
      {summary && (
        <span role="status" className="max-w-sm text-right text-xs text-muted-foreground">
          {summary}
        </span>
      )}
    </div>
  );
}

export function DeleteDependencyButton({ id }: { id: string }) {
  return (
    <ActionButton
      variant="ghost"
      size="xs"
      confirmText="Remove this dependency? Pending proposals keep their original impact snapshot."
      run={() => deleteDependency(id)}
    >
      Remove
    </ActionButton>
  );
}
