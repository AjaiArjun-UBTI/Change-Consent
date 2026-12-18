"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createChangeRequest } from "@/lib/actions";
import { CHANGE_TYPE_LABELS, DATA_TYPES, type ChangeType } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { selectClass } from "@/components/ui-bits";

export type RequestField = { id: string; label: string; values: { id: string; value: string }[] };

export function RequestForm({ fields }: { fields: RequestField[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldId, setFieldId] = useState(fields[0]?.id ?? "");
  const [type, setType] = useState<ChangeType>("rename_value");
  const field = fields.find((f) => f.id === fieldId);

  if (fields.length === 0) return <p className="text-sm text-muted-foreground">The catalog is empty. A data owner needs to sync metadata first.</p>;

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      action={(fd) =>
        start(async () => {
          setError(null);
          const res = await createChangeRequest({
            field: fieldId,
            value: String(fd.get("value") ?? "") || null,
            changeType: String(fd.get("type")),
            title: String(fd.get("title") ?? ""),
            details: String(fd.get("details") ?? ""),
            reason: String(fd.get("reason") ?? ""),
            proposedName: String(fd.get("proposed_name") ?? ""),
            proposedDataType: String(fd.get("proposed_data_type") ?? ""),
          });
          if (!res.ok) setError(res.error);
          else router.refresh();
        })
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="rq-field">Which field is it about?</Label>
        <select id="rq-field" className={selectClass} value={fieldId} onChange={(e) => setFieldId(e.target.value)}>
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="rq-value">A specific value (optional)</Label>
        <select id="rq-value" name="value" className={selectClass} key={fieldId} defaultValue="">
          <option value="">None</option>
          {field?.values.map((v) => (
            <option key={v.id} value={v.id}>
              {v.value}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="rq-type">Closest kind of change</Label>
        <select id="rq-type" name="type" className={selectClass} value={type} onChange={(e) => setType(e.target.value as ChangeType)}>
          {(Object.keys(CHANGE_TYPE_LABELS) as ChangeType[]).map((t) => (
            <option key={t} value={t}>
              {CHANGE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      {(type === "rename_field" || type === "rename_value") && (
        <div className="space-y-1.5">
          <Label htmlFor="rq-name">{type === "rename_value" ? "New value" : "New column name"}</Label>
          <Input id="rq-name" name="proposed_name" placeholder={type === "rename_value" ? "Completed" : "order_total"} />
        </div>
      )}
      {type === "change_data_type" && (
        <div className="space-y-1.5">
          <Label htmlFor="rq-dtype">New data type</Label>
          <select id="rq-dtype" name="proposed_data_type" className={selectClass} defaultValue="">
            <option value="">Choose…</option>
            {DATA_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="rq-title">Short title</Label>
        <Input id="rq-title" name="title" required placeholder="Add a Cancelled value to order status" />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="rq-details">What do you need?</Label>
        <Textarea id="rq-details" name="details" rows={2} placeholder="Describe the change you want" />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="rq-reason">Why?</Label>
        <Textarea id="rq-reason" name="reason" rows={2} required placeholder="The business reason" />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send request"}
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
