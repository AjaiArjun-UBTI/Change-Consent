"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppWindow, BarChart3, Check, ChevronDown, ChevronRight, FileCode, LayoutDashboard, Workflow, type LucideIcon } from "lucide-react";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerConsumer, type DependencyTarget } from "@/lib/actions";
import type { CatalogTree } from "@/lib/catalog-tree";
import { cn } from "@/lib/utils";
import type { VariantProps } from "class-variance-authority";

const TYPES: { id: string; label: string; hint: string; icon: LucideIcon }[] = [
  { id: "report", label: "Report", hint: "Power BI, Excel, a PDF…", icon: BarChart3 },
  { id: "dashboard", label: "Dashboard", hint: "Live charts and tiles", icon: LayoutDashboard },
  { id: "sql_script", label: "SQL script", hint: "A query or stored script", icon: FileCode },
  { id: "pipeline", label: "Pipeline", hint: "A data load or ETL job", icon: Workflow },
  { id: "application", label: "Application", hint: "An app that reads this data", icon: AppWindow },
];
const STEPS = ["What do you have?", "What data does it use?", "Review"];

type Item = { lead: string; name: string };

/** One button that opens the guided three-step registration. */
export function RegisterButton({
  tree,
  label = "Register what I use",
  initialTable = null,
  variant,
  size,
  className,
}: {
  tree: CatalogTree;
  label?: string;
  initialTable?: string | null;
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tell Ripple what you use</DialogTitle>
            <DialogDescription>You will be asked before anyone changes the data you pick.</DialogDescription>
          </DialogHeader>
          {open && <Flow tree={tree} initialTable={initialTable} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Flow({ tree, initialTable, onClose }: { tree: CatalogTree; initialTable: string | null; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [step, setStep] = useState(initialTable ? 2 : 1);
  const [type, setType] = useState("");
  const [name, setName] = useState("");
  const [where, setWhere] = useState("");
  const [tables, setTables] = useState<Set<string>>(new Set(initialTable ? [initialTable] : []));
  const [cols, setCols] = useState<Set<string>>(new Set());
  const [vals, setVals] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Item[] | null>(null);

  const edit = (set: Set<string>, fn: (s: Set<string>) => void) => {
    const next = new Set(set);
    fn(next);
    return next;
  };

  function toggleTable(t: string) {
    if (tables.has(t)) return setTables(edit(tables, (s) => s.delete(t)));
    setTables(edit(tables, (s) => s.add(t)));
    setCols(edit(cols, (s) => [...s].filter((k) => k.startsWith(`${t}.`)).forEach((k) => s.delete(k))));
    setVals(edit(vals, (s) => [...s].filter((k) => k.startsWith(`${t}.`)).forEach((k) => s.delete(k))));
  }
  function toggleCol(t: string, c: string) {
    const key = `${t}.${c}`;
    if (cols.has(key)) return setCols(edit(cols, (s) => s.delete(key)));
    setCols(edit(cols, (s) => s.add(key)));
    setVals(edit(vals, (s) => [...s].filter((k) => k.startsWith(`${key}=`)).forEach((k) => s.delete(k))));
  }
  function toggleVal(t: string, c: string, v: string) {
    const key = `${t}.${c}=${v}`;
    if (vals.has(key)) return setVals(edit(vals, (s) => s.delete(key)));
    setVals(edit(vals, (s) => s.add(key)));
    setCols(edit(cols, (s) => s.delete(`${t}.${c}`)));
  }
  const toggleOpen = (k: string) => setExpanded(edit(expanded, (s) => (s.has(k) ? s.delete(k) : s.add(k))));

  const needle = q.trim().toLowerCase();
  const hit = (s: string) => needle !== "" && s.toLowerCase().includes(needle);

  // What the user will be asked about, in plain words and as RPC input.
  const items: Item[] = [];
  const deps: DependencyTarget[] = [];
  for (const t of tree) {
    if (tables.has(t.name)) {
      items.push({ lead: "the table", name: t.name });
      deps.push({ table: t.name, field: null, value: null });
      continue;
    }
    for (const c of t.columns) {
      const ck = `${t.name}.${c.name}`;
      if (cols.has(ck)) {
        items.push({ lead: "the column", name: ck });
        deps.push({ table: t.name, field: c.name, value: null });
      } else {
        const chosen = c.values.filter((v) => vals.has(`${ck}=${v}`));
        if (chosen.length > 0) {
          items.push({ lead: chosen.length > 1 ? "the values" : "the value", name: `${chosen.join(", ")} of ${ck}` });
          chosen.forEach((v) => deps.push({ table: t.name, field: c.name, value: v }));
        }
      }
    }
  }

  function next() {
    setError(null);
    if (step === 1) {
      if (!type) return setError("Pick what kind of thing it is.");
      if (!name.trim()) return setError("Give it a name.");
    }
    if (step === 2) {
      if (deps.length === 0) return setError("Tick at least one table, column or value.");
      if (!type || !name.trim()) {
        setStep(1);
        return setError("First tell us what you have and what it is called.");
      }
    }
    setStep(step + 1);
  }

  function save() {
    start(async () => {
      setError(null);
      const res = await registerConsumer(name.trim(), type, where.trim(), deps);
      if (!res.ok) return setError(res.error);
      setSaved(items);
      router.refresh();
    });
  }

  function reset() {
    setSaved(null);
    setStep(1);
    setType("");
    setName("");
    setWhere("");
    setTables(new Set());
    setCols(new Set());
    setVals(new Set());
  }

  if (saved) {
    const first = tree.find((t) => deps.some((d) => d.table === t.name))?.name ?? "";
    return (
      <div className="space-y-4" role="status">
        <div className="flex items-center gap-2 text-[#15803d]">
          <Check className="size-5" aria-hidden="true" />
          <span className="font-medium">Saved “{name.trim()}”</span>
        </div>
        <div>
          <h3 className="mb-1.5 text-sm font-semibold">You&apos;ll be asked before any change to:</h3>
          <ul className="list-inside list-disc space-y-1 text-sm">
            {saved.map((i) => (
              <li key={`${i.lead}${i.name}`}>
                {i.lead} <code className="rounded bg-muted px-1 font-mono text-xs">{i.name}</code>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap gap-3 pt-1 text-sm">
          <Link href={`/explorer?q=${encodeURIComponent(first)}`} onClick={onClose} className="font-medium text-[#0b4b53] underline">
            See who else uses this data
          </Link>
          <button type="button" onClick={reset} className="font-medium text-[#0b4b53] underline">
            Add another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap items-center gap-3 text-sm" aria-label="Progress">
        {STEPS.map((s, i) => {
          const state = step === i + 1 ? "current" : step > i + 1 ? "done" : "todo";
          return (
            <li key={s} aria-current={state === "current" ? "step" : undefined} className="flex items-center gap-2">
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-xs font-semibold",
                  state === "todo" ? "bg-[#eceef1] text-muted-foreground" : "bg-primary text-primary-foreground",
                )}
              >
                {state === "done" ? "✓" : i + 1}
              </span>
              <span className={state === "current" ? "font-medium" : "text-muted-foreground"}>{s}</span>
              {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-border" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="What do you have?">
            {TYPES.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={type === t.id}
                  onClick={() => setType(t.id)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition-colors",
                    type === t.id ? "border-primary bg-[#eef6f6]" : "hover:bg-muted/50",
                  )}
                >
                  <Icon className="size-6 text-primary" strokeWidth={1.6} aria-hidden="true" />
                  <span className="text-sm font-medium">{t.label}</span>
                  <span className="text-[11px] leading-tight text-muted-foreground">{t.hint}</span>
                </button>
              );
            })}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rc-name">Name</Label>
            <Input id="rc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Monthly sales report" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rc-where">Where it lives (optional)</Label>
            <Input id="rc-where" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="A link or a file path" />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <Input aria-label="Search tables, columns and values" placeholder="Search tables, columns and values" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-72 overflow-y-auto rounded-lg border p-2 text-sm">
            {tree.length === 0 && <p className="p-2 text-muted-foreground">The catalog is empty. A data owner needs to sync metadata first.</p>}
            {tree.map((t) => {
              const tableHit = hit(t.name);
              const anyHit = tableHit || t.columns.some((c) => hit(c.name) || c.values.some(hit));
              if (needle && !anyHit) return null;
              const tOpen = expanded.has(t.name) || Boolean(needle);
              const whole = tables.has(t.name);
              return (
                <div key={t.name} className="py-0.5">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => toggleOpen(t.name)} aria-label={`${tOpen ? "Collapse" : "Expand"} ${t.name}`} className="text-muted-foreground">
                      {tOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                    </button>
                    <label className="flex flex-1 cursor-pointer items-center gap-2 font-medium">
                      <input type="checkbox" checked={whole} onChange={() => toggleTable(t.name)} />
                      <span className="font-mono">{t.name}</span>
                      <span className="text-xs font-normal text-muted-foreground">whole table</span>
                    </label>
                  </div>
                  {tOpen && (
                    <div className="ml-6 border-l pl-3">
                      {t.columns.map((c) => {
                        const ck = `${t.name}.${c.name}`;
                        if (needle && !tableHit && !hit(c.name) && !c.values.some(hit)) return null;
                        const colOn = whole || cols.has(ck);
                        const someVals = c.values.some((v) => vals.has(`${ck}=${v}`));
                        const cOpen = expanded.has(ck) || (Boolean(needle) && c.values.some(hit));
                        return (
                          <div key={c.name}>
                            <div className="flex items-center gap-1.5 py-0.5">
                              {c.values.length > 0 ? (
                                <button type="button" onClick={() => toggleOpen(ck)} aria-label={`${cOpen ? "Collapse" : "Expand"} ${c.name}`} className="text-muted-foreground">
                                  {cOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                                </button>
                              ) : (
                                <span className="size-4" aria-hidden="true" />
                              )}
                              <label className="flex flex-1 cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={colOn}
                                  disabled={whole}
                                  ref={(el) => {
                                    if (el) el.indeterminate = !colOn && someVals;
                                  }}
                                  onChange={() => toggleCol(t.name, c.name)}
                                />
                                <span className="font-mono">{c.name}</span>
                                <span className="text-xs text-muted-foreground">{c.dataType}</span>
                              </label>
                            </div>
                            {cOpen && (
                              <div className="ml-7 space-y-0.5 pb-1">
                                <p className="text-xs text-muted-foreground">Tick only the values you rely on.</p>
                                {c.values.map((v) => (
                                  <label key={v} className="flex cursor-pointer items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={colOn || vals.has(`${ck}=${v}`)}
                                      disabled={colOn}
                                      onChange={() => toggleVal(t.name, c.name, v)}
                                    />
                                    <span>{v}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="min-h-5 text-sm text-[#0b4b53]" aria-live="polite">
            {items.length === 0
              ? "Nothing ticked yet."
              : (
                <>
                  You will be asked before any change to{" "}
                  {items.map((i, n) => (
                    <span key={`${i.lead}${i.name}`}>
                      {n > 0 && (n === items.length - 1 ? ", and to " : ", ")}
                      {i.lead} <code className="rounded bg-muted px-1 font-mono text-xs">{i.name}</code>
                    </span>
                  ))}
                  .
                </>
              )}
          </p>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3 text-sm">
          <p>
            <span className="font-medium">{name.trim()}</span> <span className="text-muted-foreground">({TYPES.find((t) => t.id === type)?.label.toLowerCase()}{where.trim() ? `, ${where.trim()}` : ""})</span>
          </p>
          <div>
            <h3 className="mb-1.5 font-semibold">You will be asked before any change to:</h3>
            <ul className="list-inside list-disc space-y-1">
              {items.map((i) => (
                <li key={`${i.lead}${i.name}`}>
                  {i.lead} <code className="rounded bg-muted px-1 font-mono text-xs">{i.name}</code>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-1">
        {step > 1 && (
          <Button type="button" variant="outline" onClick={() => setStep(step - 1)} disabled={pending}>
            Back
          </Button>
        )}
        {step < 3 ? (
          <Button type="button" onClick={next}>
            Next
          </Button>
        ) : (
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        )}
      </div>
    </div>
  );
}
