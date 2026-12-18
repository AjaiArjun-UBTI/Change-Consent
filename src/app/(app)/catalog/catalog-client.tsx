"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionButton } from "@/components/action-button";
import { selectClass } from "@/components/ui-bits";
import { deleteDependency, registerAsset, registerDependency, setGuardMode, syncMetadata } from "@/lib/actions";

export interface FieldOption {
  id: string;
  label: string;
  values: { id: string; value: string }[];
}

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

export function RegisterAssetForm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      action={(fd) =>
        start(async () => {
          setError(null);
          const res = await registerAsset(
            String(fd.get("type")),
            String(fd.get("name")),
            String(fd.get("source")),
            String(fd.get("description")),
          );
          if (!res.ok) setError(res.error);
          else router.refresh();
        })
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="asset-type">Type</Label>
        <select id="asset-type" name="type" className={selectClass}>
          <option value="report">Report</option>
          <option value="dashboard">Dashboard</option>
          <option value="sql_script">SQL script</option>
          <option value="pipeline">Pipeline</option>
          <option value="application">Application</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="asset-name">Name</Label>
        <Input id="asset-name" name="name" required placeholder="Quarterly Orders Report" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="asset-source">Tool / source</Label>
        <Input id="asset-source" name="source" placeholder="Power BI" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="asset-desc">Description</Label>
        <Input id="asset-desc" name="description" placeholder="What it is used for" />
      </div>
      <div className="flex items-center gap-3 sm:col-span-4">
        <Button type="submit" disabled={pending}>
          {pending ? "Registering…" : "Register as mine"}
        </Button>
        {error && (
          <span role="alert" className="text-sm text-destructive">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}

export function RegisterDependencyForm({
  myAssets,
  fields,
  tables,
}: {
  myAssets: { id: string; name: string }[];
  fields: FieldOption[];
  tables: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldId, setFieldId] = useState(fields[0]?.id ?? "");
  const [scope, setScope] = useState<"table" | "field" | "value">("field");
  const [tableId, setTableId] = useState(tables[0]?.id ?? "");
  const field = fields.find((f) => f.id === fieldId);

  if (myAssets.length === 0) {
    return <p className="text-sm text-muted-foreground">Register a report, dashboard or SQL script you own first (above), then record what it uses.</p>;
  }
  if (fields.length === 0) {
    return <p className="text-sm text-muted-foreground">The catalog is empty. A data owner needs to run “Sync metadata” first.</p>;
  }

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      action={(fd) =>
        start(async () => {
          setError(null);
          const valueId = scope === "value" ? String(fd.get("value") ?? "") : "";
          const res = await registerDependency(
            String(fd.get("consumer")),
            scope === "field" ? fieldId : null,
            valueId || null,
            String(fd.get("note") ?? ""),
            scope === "table" ? tableId : null,
          );
          if (!res.ok) setError(res.error);
          else router.refresh();
        })
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="dep-consumer">My report, script or app</Label>
        <select id="dep-consumer" name="consumer" className={selectClass}>
          {myAssets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="dep-field">It uses this field</Label>
        <select
          id="dep-field"
          className={selectClass}
          value={fieldId}
          onChange={(e) => {
            setFieldId(e.target.value);
            setScope("field");
          }}
        >
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">What do you want to be told about?</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" checked={scope === "table"} onChange={() => setScope("table")} className="mt-1" />
          <span>
            Any change to a whole table <span className="text-muted-foreground">(every column and value; ignores the field above)</span>
          </span>
        </label>
        {scope === "table" && (
          <select aria-label="Table" className={`${selectClass} max-w-xs`} value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" checked={scope === "field"} onChange={() => setScope("field")} className="mt-1" />
          <span>
            The field in general <span className="text-muted-foreground">(any change to it may affect me: a “broad match”)</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            checked={scope === "value"}
            onChange={() => setScope("value")}
            disabled={!field || field.values.length === 0}
            className="mt-1"
          />
          <span>
            One specific accepted value <span className="text-muted-foreground">(for example a filter on “Closed”: an “exact match”)</span>
          </span>
        </label>
        {scope === "value" && field && (
          <select name="value" aria-label="Value" className={`${selectClass} max-w-xs`}>
            {field.values.map((v) => (
              <option key={v.id} value={v.id}>
                {v.value}
              </option>
            ))}
          </select>
        )}
      </fieldset>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="dep-note">Note (optional)</Label>
        <Input id="dep-note" name="note" placeholder="e.g. Report filters on order_status = 'Closed'" />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Register dependency"}
        </Button>
        {error && (
          <span role="alert" className="text-sm text-destructive">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
