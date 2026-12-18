"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MatchBadge } from "@/components/badges";
import { CoverageNote, selectClass } from "@/components/ui-bits";
import { previewImpact, saveDraft, submitProposal } from "@/lib/actions";
import { CHANGE_TYPE_LABELS, type ChangeType, type DraftInput, type ImpactRow } from "@/lib/types";

export interface WizardField {
  id: string;
  label: string;
  dataType: string;
  values: { id: string; value: string }[];
}

const STEPS = ["Choose target", "Describe the change", "Review and submit"];
const today = () => new Date().toLocaleDateString("en-CA");

export function ProposalWizard({
  fields,
  meId,
  draft,
}: {
  fields: WizardField[];
  meId: string;
  draft: (DraftInput & { id: string }) | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [step, setStep] = useState(1);
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const initialField = fields.find((f) => f.values.length > 0) ?? fields[0];
  const [form, setForm] = useState<DraftInput>(
    draft ?? {
      title: "",
      target_field_id: initialField?.id ?? "",
      target_value_id: initialField?.values[0]?.id ?? null,
      change_type: "rename_value",
      current_definition: initialField?.values[0]?.value ?? "",
      proposed_definition: "",
      reason: "",
      proposed_implementation_date: "",
      approval_deadline: "",
      implementation_notes: "",
    },
  );
  const set = <K extends keyof DraftInput>(k: K, v: DraftInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const field = fields.find((f) => f.id === form.target_field_id);
  const valueNeeded = form.change_type === "rename_value";
  const valueAllowed = valueNeeded || form.change_type === "modify_calculation";
  const value = field?.values.find((v) => v.id === form.target_value_id);
  const targetReady = Boolean(field) && (!valueNeeded || Boolean(value));
  const targetText = field ? `${field.label}${value ? ` = ${value.value}` : ""}` : "";

  const impactKey = targetReady && field ? `${field.id}|${form.target_value_id}|${form.change_type}` : null;
  const [result, setResult] = useState<{ key: string; rows: ImpactRow[] | null; error: string | null } | null>(null);
  const current = result && result.key === impactKey ? result : null;
  const impact = current?.rows ?? null;
  const impactError = current?.error ?? null;
  const impactLoading = impactKey !== null && !current;

  // Impact appears as soon as the target and change are chosen; stale responses are ignored via the key.
  useEffect(() => {
    if (!impactKey || !field) return;
    let cancelled = false;
    previewImpact(field.id, form.target_value_id, form.change_type).then((res) => {
      if (cancelled) return;
      setResult(res.ok ? { key: impactKey, rows: res.data ?? [], error: null } : { key: impactKey, rows: null, error: res.error ?? "Failed" });
    });
    return () => {
      cancelled = true;
    };
  }, [impactKey, field, form.target_value_id, form.change_type]);

  function pickTarget(patch: Partial<DraftInput>) {
    const next = { ...form, ...patch };
    const f = fields.find((x) => x.id === next.target_field_id);
    if (!(next.change_type === "rename_value" || next.change_type === "modify_calculation")) next.target_value_id = null;
    if (next.change_type === "rename_value" && f && !f.values.some((v) => v.id === next.target_value_id)) {
      next.target_value_id = f.values[0]?.id ?? null;
    }
    const v = f?.values.find((x) => x.id === next.target_value_id);
    next.current_definition = v
      ? v.value
      : next.change_type === "change_data_type"
        ? (f?.dataType ?? "")
        : (f?.label.split(".").pop() ?? "");
    setForm(next);
  }

  const stakeholders = useMemo(() => {
    const m = new Map<string, string>();
    (impact ?? []).filter((r) => r.owner_id !== meId).forEach((r) => m.set(r.owner_id, r.owner_name));
    return [...m.values()];
  }, [impact, meId]);

  function validateDescribe(): string | null {
    if (!form.title.trim()) return "Give the change a title.";
    if (!form.current_definition.trim() || !form.proposed_definition.trim()) return "Fill in both the current and proposed definition.";
    if (!form.reason.trim()) return "Explain the reason for the change.";
    if (!form.proposed_implementation_date || !form.approval_deadline) return "Set the approval deadline and implementation date.";
    if (form.approval_deadline < today()) return "The approval deadline cannot be in the past.";
    if (form.approval_deadline > form.proposed_implementation_date) return "The approval deadline must be on or before the implementation date.";
    return null;
  }

  async function persist(): Promise<string | null> {
    const res = await saveDraft(draftId, form);
    if (!res.ok) {
      setError(res.error);
      return null;
    }
    setDraftId(res.data as string);
    return res.data as string;
  }

  const next = () =>
    start(async () => {
      setError(null);
      if (step === 1) {
        if (!targetReady) return setError("Choose a target and, for a value rename, the value.");
        if (await persist()) setStep(2);
      } else if (step === 2) {
        const v = validateDescribe();
        if (v) return setError(v);
        if (await persist()) setStep(3);
      }
    });

  const saveOnly = () =>
    start(async () => {
      setError(null);
      if (!targetReady) return setError("Choose a target first.");
      if (await persist()) setSaved(`Draft saved at ${new Date().toLocaleTimeString()}`);
    });

  const submit = () =>
    start(async () => {
      setError(null);
      const v = validateDescribe();
      if (v) return setError(v);
      const id = await persist();
      if (!id) return;
      const res = await submitProposal(id);
      if (!res.ok) return setError(res.error);
      router.push(`/proposals/${id}`);
    });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-4">
        <ol className="flex flex-wrap items-center gap-3 text-sm" aria-label="Progress">
          {STEPS.map((s, i) => {
            const state = step === i + 1 ? "current" : step > i + 1 ? "done" : "todo";
            return (
              <li key={s} aria-current={state === "current" ? "step" : undefined} className="flex items-center gap-2">
                <span
                  className={`flex size-6 items-center justify-center rounded-full text-xs font-semibold ${
                    state === "todo" ? "bg-[#eceef1] text-muted-foreground" : "bg-primary text-primary-foreground"
                  }`}
                >
                  {state === "done" ? "✓" : i + 1}
                </span>
                <span className={state === "current" ? "font-medium" : "text-muted-foreground"}>{s}</span>
                {i < STEPS.length - 1 && <span className="mx-1 h-px w-8 bg-border" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>

        <Card>
          <CardHeader>
            <CardTitle>{STEPS[step - 1]}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 1 && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="type">What kind of change?</Label>
                  <select id="type" className={selectClass} value={form.change_type} onChange={(e) => pickTarget({ change_type: e.target.value as ChangeType })}>
                    {(Object.keys(CHANGE_TYPE_LABELS) as ChangeType[]).map((t) => (
                      <option key={t} value={t}>
                        {CHANGE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="field">Field</Label>
                  <select id="field" className={selectClass} value={form.target_field_id} onChange={(e) => pickTarget({ target_field_id: e.target.value, target_value_id: null })}>
                    {fields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                {valueAllowed && (
                  <div className="space-y-1.5">
                    <Label htmlFor="value">{valueNeeded ? "Accepted value to change" : "Specific value (optional)"}</Label>
                    <select id="value" className={selectClass} value={form.target_value_id ?? ""} onChange={(e) => pickTarget({ target_value_id: e.target.value || null })}>
                      {!valueNeeded && <option value="">Whole field</option>}
                      {field?.values.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.value}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {fields.length === 0 && (
                  <p className="text-sm text-muted-foreground">The catalog is empty. Run “Sync metadata” in the Data Catalog first.</p>
                )}
              </>
            )}

            {step === 2 && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="title">Title</Label>
                  <Input id="title" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Rename Closed to Completed" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="cur">Current definition</Label>
                    <Input id="cur" value={form.current_definition} onChange={(e) => set("current_definition", e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prop">Proposed definition</Label>
                    <Input id="prop" value={form.proposed_definition} onChange={(e) => set("proposed_definition", e.target.value)} placeholder="Completed" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reason">Reason</Label>
                  <Textarea id="reason" value={form.reason} onChange={(e) => set("reason", e.target.value)} placeholder="Standardize order lifecycle terminology" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="deadline">Approval deadline</Label>
                    <Input id="deadline" type="date" min={today()} max={form.proposed_implementation_date || undefined} value={form.approval_deadline} onChange={(e) => set("approval_deadline", e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="impl">Proposed implementation date</Label>
                    <Input id="impl" type="date" min={form.approval_deadline || today()} value={form.proposed_implementation_date} onChange={(e) => set("proposed_implementation_date", e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="notes">Implementation notes (optional)</Label>
                  <Textarea id="notes" value={form.implementation_notes} onChange={(e) => set("implementation_notes", e.target.value)} />
                </div>
              </>
            )}

            {step === 3 && (
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <Item label="Title" value={form.title} />
                <Item label="Change type" value={CHANGE_TYPE_LABELS[form.change_type]} />
                <Item label="Target" value={targetText} />
                <Item label="Current → proposed" value={`${form.current_definition} → ${form.proposed_definition}`} />
                <Item label="Approval deadline" value={form.approval_deadline} />
                <Item label="Implementation date" value={form.proposed_implementation_date} />
                <div className="sm:col-span-2">
                  <Item label="Reason" value={form.reason} />
                </div>
                {form.implementation_notes && (
                  <div className="sm:col-span-2">
                    <Item label="Implementation notes" value={form.implementation_notes} />
                  </div>
                )}
                <p className="text-muted-foreground sm:col-span-2">
                  Submitting snapshots the impact shown on the right and sends an approval request to each stakeholder. The change is not authorised until
                  every stakeholder approves.
                </p>
              </dl>
            )}

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {saved && <p role="status" className="text-sm text-muted-foreground">{saved}</p>}

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {step > 1 && (
                <Button type="button" variant="outline" onClick={() => setStep(step - 1)} disabled={pending}>
                  Back
                </Button>
              )}
              {step < 3 && (
                <Button type="button" onClick={next} disabled={pending || !targetReady}>
                  {pending ? "Saving…" : "Save and continue"}
                </Button>
              )}
              {step === 3 && (
                <Button type="button" onClick={submit} disabled={pending}>
                  {pending ? "Submitting…" : "Submit for approval"}
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={saveOnly} disabled={pending}>
                Save draft
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <aside aria-label="Impact analysis" className="lg:sticky lg:top-4 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle>Impact analysis</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!targetReady && <p className="text-muted-foreground">Choose a target and change type to see who is affected.</p>}
            {targetReady && impactLoading && <p className="text-muted-foreground">Checking registered dependencies…</p>}
            {impactError && <p role="alert" className="text-destructive">{impactError}</p>}
            {targetReady && impact && !impactLoading && (
              <>
                <div className="flex gap-8">
                  <Stat n={new Set(impact.map((r) => r.consumer_asset_id)).size} label="Impacted assets" />
                  <Stat n={stakeholders.length} label="Approvals required" />
                </div>
                {impact.length === 0 ? (
                  <p className="rounded-md border border-[#f2d9a6] bg-[#fffbeb] p-2 text-[#92400e]">
                    No registered dependencies on {targetText}. No approvals would be required, but coverage may be incomplete.
                  </p>
                ) : (
                  <>
                    <ul className="space-y-2">
                      {impact.map((r) => (
                        <li key={r.dependency_id} className="flex gap-3 rounded-xl border bg-white p-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#e4f1f2] text-xs font-semibold text-[#0b4b53]">
                            {r.owner_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="font-semibold">{r.asset_name}</div>
                            <div className="text-xs text-muted-foreground">
                              {r.owner_name} · {r.asset_type}
                              {r.owner_id === meId && " (you: no approval needed)"}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <MatchBadge match={r.match_type} />
                              <span className="text-muted-foreground">{r.target_label}</span>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p>
                      <span className="font-medium">Business impact:</span> {new Set(impact.map((r) => r.consumer_asset_id)).size} registered report(s) or
                      dashboard(s) rely on {targetText}. After a “{CHANGE_TYPE_LABELS[form.change_type].toLowerCase()}” change, filters and calculations that
                      still use the old definition can show wrong numbers without any error.
                    </p>
                  </>
                )}
                <CoverageNote />
              </>
            )}
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div>
      <div className="text-2xl font-semibold tabular-nums">{n}</div>
      <div className="text-[13px] text-muted-foreground">{label}</div>
    </div>
  );
}
