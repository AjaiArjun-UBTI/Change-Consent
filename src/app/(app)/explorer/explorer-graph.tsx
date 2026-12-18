"use client";

import "@xyflow/react/dist/style.css";
import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  AppWindow,
  BarChart3,
  ChevronDown,
  ChevronRight,
  FileCode,
  LayoutDashboard,
  Table2,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { Background, Controls, Handle, MiniMap, Panel, Position, ReactFlow, type NodeProps, type NodeTypes } from "@xyflow/react";
import { cn } from "@/lib/utils";
import {
  HEADER_H,
  RING,
  ROW_H,
  TEAL,
  buildGraph,
  depsAffectedBy,
  type ConsumerNodeData,
  type GraphData,
  type Selection,
  type TableNodeData,
} from "./build-graph";

const ICONS: Record<string, LucideIcon> = {
  report: BarChart3,
  dashboard: LayoutDashboard,
  sql_script: FileCode,
  pipeline: Workflow,
  application: AppWindow,
};
const TYPE_LABEL: Record<string, string> = {
  report: "Report",
  dashboard: "Dashboard",
  sql_script: "SQL script",
  pipeline: "Pipeline",
  application: "Application",
};

const handleClass = "!size-2 !min-h-0 !min-w-0 !border-0 !bg-[#0f6b75]";

function ConsumerNode({ data }: NodeProps) {
  const d = data as ConsumerNodeData;
  const Icon = ICONS[d.consumer.type] ?? BarChart3;
  return (
    <button
      type="button"
      onClick={() => d.select({ kind: "consumer", id: d.consumer.id })}
      style={d.ring ? { boxShadow: `0 0 0 3px ${d.ring}` } : undefined}
      className={cn(
        "relative flex h-[68px] w-64 items-center gap-3 rounded-[14px] border bg-card px-3 text-left transition-opacity",
        d.selected && "border-[#0f6b75] ring-2 ring-[#0f6b75]/30",
        d.mine && !d.selected && "border-[#5cc8d2]",
        d.dim && "opacity-25",
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#eef6f6] text-[#0f6b75]">
        <Icon className="size-5" strokeWidth={1.6} aria-hidden="true" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-[13px] font-semibold">{d.consumer.name}</span>
        <span className="block truncate text-[12px] text-muted-foreground">
          {TYPE_LABEL[d.consumer.type] ?? d.consumer.type} · {d.consumer.ownerName}
        </span>
      </span>
      <Handle type="source" position={Position.Right} id="out" className={handleClass} />
    </button>
  );
}

function TableNode({ data }: NodeProps) {
  const d = data as TableNodeData;
  return (
    <div className={cn("w-72 overflow-hidden rounded-[10px] border bg-card text-[12.5px] transition-opacity", d.dim && "opacity-25")}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => d.select({ kind: "table", id: d.table.id })}
        onKeyDown={(e) => e.key === "Enter" && d.select({ kind: "table", id: d.table.id })}
        style={{ height: HEADER_H }}
        className={cn(
          "relative flex cursor-pointer items-center gap-2 bg-[#14181f] px-3 text-white",
          d.selected && "bg-[#0f6b75]",
          !d.table.present && "opacity-70",
        )}
      >
        <Table2 className="size-4 text-[#5cc8d2]" aria-hidden="true" />
        <span className={cn("font-mono text-[13px] font-medium", !d.table.present && "line-through")}>{d.table.name}</span>
        <Handle type="target" position={Position.Left} id={`h-t-${d.table.id}`} className={handleClass} />
      </div>
      {d.rows.map((r) => (
        <div
          key={`${r.kind}-${r.id}`}
          role="button"
          tabIndex={0}
          onClick={() => d.select({ kind: r.kind, id: r.id })}
          onKeyDown={(e) => e.key === "Enter" && d.select({ kind: r.kind, id: r.id })}
          style={{ height: ROW_H }}
          className={cn(
            "relative flex cursor-pointer items-center gap-1.5 border-t border-[#eef0ec] pr-3 transition-colors hover:bg-muted/60",
            r.indent ? "pl-9" : "pl-3",
            r.selected && "bg-[#e3f1f2]",
            r.target && "bg-[#fee2e2] ring-1 ring-inset ring-[#dc2626]",
            r.used && !r.selected && !r.target && "bg-[#f4f9f9]",
            r.dim && "opacity-30",
          )}
        >
          {r.expandable ? (
            <button
              type="button"
              aria-label={`${r.expanded ? "Collapse" : "Expand"} ${r.label}`}
              onClick={(e) => {
                e.stopPropagation();
                d.toggle(r.id);
              }}
              className="text-muted-foreground"
            >
              {r.expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>
          ) : (
            !r.indent && <span className="size-3.5" aria-hidden="true" />
          )}
          <span className={cn("truncate font-mono", !r.present && "text-muted-foreground line-through", r.indent && "font-sans")}>{r.label}</span>
          {r.dataType && <span className="ml-auto truncate text-[11px] text-muted-foreground">{r.dataType}</span>}
          <Handle
            type="target"
            position={Position.Left}
            id={r.kind === "column" ? `h-c-${r.id}` : `h-v-${r.id}`}
            className={handleClass}
          />
        </div>
      ))}
    </div>
  );
}

const nodeTypes: NodeTypes = { consumer: ConsumerNode, table: TableNode };

export default function ExplorerGraph({ data, q }: { data: GraphData; q: string }) {
  const [selected, setSelected] = useState<Selection | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    // Columns with a value-level dependency (and the proposal's target column) start expanded.
    const s = new Set<string>();
    const colOf = new Map<string, string>();
    for (const t of data.tables) for (const c of t.columns) for (const v of c.values) colOf.set(v.id, c.id);
    for (const d of data.deps) if (d.valueId && colOf.has(d.valueId)) s.add(colOf.get(d.valueId)!);
    if (data.focus?.valueId && colOf.has(data.focus.valueId)) s.add(colOf.get(data.focus.valueId)!);
    return s;
  });

  const select = useCallback((s: Selection) => setSelected((cur) => (cur && cur.kind === s.kind && cur.id === s.id ? null : s)), []);
  const toggle = useCallback(
    (id: string) =>
      setExpanded((cur) => {
        const next = new Set(cur);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  const { nodes, edges } = useMemo(
    () => buildGraph(data, { expanded, selected, q, onlyMine }, { select, toggle }),
    [data, expanded, selected, q, onlyMine, select, toggle],
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="h-[calc(100vh-15rem)] min-h-[520px] overflow-hidden rounded-[14px] border bg-[#f7f8f5]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.25}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          onPaneClick={() => setSelected(null)}
        >
          <Background gap={20} color="#e3e6e0" />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable nodeColor={() => TEAL} maskColor="rgba(243,244,241,0.7)" />
          <Panel position="top-left">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card/95 px-3 py-2 text-xs shadow-sm">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
                Only mine
              </label>
              <span className="flex items-center gap-1.5">
                <svg width="26" height="8" aria-hidden="true">
                  <line x1="0" y1="4" x2="26" y2="4" stroke={TEAL} strokeWidth="2" />
                </svg>
                uses a column or value
              </span>
              <span className="flex items-center gap-1.5">
                <svg width="26" height="8" aria-hidden="true">
                  <line x1="0" y1="4" x2="26" y2="4" stroke={TEAL} strokeWidth="2" strokeDasharray="6 4" />
                </svg>
                uses the whole table
              </span>
              <span className="flex items-center gap-1.5">
                <svg width="26" height="8" aria-hidden="true">
                  <line x1="0" y1="4" x2="26" y2="4" stroke="#dc2626" strokeWidth="2" />
                </svg>
                no longer exists
              </span>
            </div>
          </Panel>
        </ReactFlow>
      </div>
      <SidePanel data={data} selected={selected} />
    </div>
  );
}

function SidePanel({ data, selected }: { data: GraphData; selected: Selection | null }) {
  const info = useMemo(() => {
    const colOf = new Map<string, { table: string; column: string; fieldId: string; tableId: string }>();
    const valOf = new Map<string, { table: string; column: string; value: string; fieldId: string; tableId: string }>();
    for (const t of data.tables)
      for (const c of t.columns) {
        colOf.set(c.id, { table: t.name, column: c.name, fieldId: c.id, tableId: t.id });
        for (const v of c.values) valOf.set(v.id, { table: t.name, column: c.name, value: v.value, fieldId: c.id, tableId: t.id });
      }
    const lk = {
      columnOf: new Map(data.tables.flatMap((t) => t.columns.map((c) => [c.id, { table: t, column: c }] as const))),
      valueOf: new Map(data.tables.flatMap((t) => t.columns.flatMap((c) => c.values.map((v) => [v.id, { table: t, column: c, value: v }] as const)))),
      tableById: new Map(data.tables.map((t) => [t.id, t] as const)),
    };
    const lead: Selection | null = selected ?? (data.focus ? (data.focus.valueId ? { kind: "value", id: data.focus.valueId } : { kind: "column", id: data.focus.fieldId }) : null);
    return { colOf, valOf, lk, lead };
  }, [data, selected]);

  const consumerById = new Map(data.consumers.map((c) => [c.id, c]));
  const lead = info.lead;
  let title = "Nothing selected";
  let affected: { consumerId: string; why: string; decision?: string }[] = [];
  let proposals = data.proposals;

  if (lead) {
    const depIds = depsAffectedBy(lead, data, info.lk);
    affected = data.deps
      .filter((d) => depIds.has(d.id))
      .map((d) => ({
        consumerId: d.consumerId,
        why: d.tableId ? "uses the whole table" : d.valueId ? "uses this value" : "uses this column",
        decision: data.focus?.consumers.find((c) => c.consumerId === d.consumerId)?.decision,
      }));
    if (!selected && data.focus) affected = affected.filter((a) => data.focus!.consumers.some((c) => c.consumerId === a.consumerId));

    if (lead.kind === "consumer") title = consumerById.get(lead.id)?.name ?? "Consumer";
    else if (lead.kind === "table") title = data.tables.find((t) => t.id === lead.id)?.name ?? "Table";
    else if (lead.kind === "column") {
      const c = info.colOf.get(lead.id);
      title = c ? `${c.table}.${c.column}` : "Column";
    } else {
      const v = info.valOf.get(lead.id);
      title = v ? `${v.table}.${v.column} = ${v.value}` : "Value";
    }

    if (lead.kind !== "consumer") {
      const colId = lead.kind === "column" ? lead.id : lead.kind === "value" ? info.valOf.get(lead.id)?.fieldId : undefined;
      const tableId = lead.kind === "table" ? lead.id : lead.kind === "column" ? info.colOf.get(lead.id)?.tableId : info.valOf.get(lead.id)?.tableId;
      proposals = data.proposals.filter((p) => {
        const pTable = info.colOf.get(p.fieldId)?.tableId;
        if (lead.kind === "table") return pTable === tableId;
        if (lead.kind === "column") return p.fieldId === colId;
        return p.fieldId === colId && (p.valueId === null || p.valueId === lead.id);
      });
    } else {
      proposals = [];
    }
  }

  const grouped = new Map<string, { consumerId: string; why: Set<string>; decision?: string }>();
  for (const a of affected) {
    const g = grouped.get(a.consumerId) ?? { consumerId: a.consumerId, why: new Set<string>(), decision: a.decision };
    g.why.add(a.why);
    grouped.set(a.consumerId, g);
  }

  return (
    <aside aria-label="Details" className="space-y-4 rounded-[14px] border bg-card p-4 text-sm">
      {data.focus && (
        <div className="rounded-lg bg-[#fef2f2] px-3 py-2 text-[13px]">
          <div className="text-xs font-medium text-[#991b1b]">Showing a proposal</div>
          <Link href={`/proposals/${data.focus.proposalId}`} className="font-medium underline">
            {data.focus.title || "(untitled draft)"}
          </Link>
        </div>
      )}
      <div>
        <div className="text-xs text-muted-foreground">{lead ? "Selected" : "Click a table row or a consumer"}</div>
        <div className="break-words font-mono text-[13px] font-medium">{title}</div>
      </div>

      {lead && lead.kind !== "consumer" && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold">If this changes, these people are affected</h3>
          {grouped.size === 0 ? (
            <p className="text-muted-foreground">Nobody has registered a dependency on it.</p>
          ) : (
            <ul className="space-y-2">
              {[...grouped.values()].map((g) => {
                const c = consumerById.get(g.consumerId);
                return (
                  <li key={g.consumerId} className="flex items-start gap-2">
                    {g.decision && <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: RING[g.decision as keyof typeof RING] }} aria-hidden="true" />}
                    <span className="leading-snug">
                      <span className="font-medium">{c?.ownerName}</span>
                      <span className="block text-[12.5px] text-muted-foreground">
                        {c?.name} · {[...g.why].join(", ")}
                        {g.decision ? ` · ${g.decision.replace("_", " ")}` : ""}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {lead?.kind === "consumer" && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold">What it uses</h3>
          <ul className="space-y-1 text-[13px]">
            {data.deps
              .filter((d) => d.consumerId === lead.id)
              .map((d) => (
                <li key={d.id}>
                  <span className="text-muted-foreground">{d.tableId ? "Whole table " : d.valueId ? "Value " : "Column "}</span>
                  <code className="font-mono text-xs">
                    {d.tableId
                      ? data.tables.find((t) => t.id === d.tableId)?.name
                      : d.valueId
                        ? `${info.valOf.get(d.valueId)?.table}.${info.valOf.get(d.valueId)?.column} = ${info.valOf.get(d.valueId)?.value}`
                        : `${info.colOf.get(d.fieldId ?? "")?.table}.${info.colOf.get(d.fieldId ?? "")?.column}`}
                  </code>
                  {d.note && <span className="block text-xs text-muted-foreground">{d.note}</span>}
                </li>
              ))}
          </ul>
          <p className="mt-2 text-[12.5px] text-muted-foreground">Owner: {consumerById.get(lead.id)?.ownerName}</p>
        </section>
      )}

      {lead && lead.kind !== "consumer" && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold">Pending proposals touching it</h3>
          {proposals.length === 0 ? (
            <p className="text-muted-foreground">None.</p>
          ) : (
            <ul className="space-y-1.5">
              {proposals.map((p) => (
                <li key={p.id}>
                  <Link href={`/proposals/${p.id}`} className="text-[#0b4b53] underline">
                    {p.title || "(untitled)"}
                  </Link>{" "}
                  <span className="text-xs text-muted-foreground">{p.status.replace("_", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {data.focus && (
        <section className="border-t pt-3 text-[12.5px]">
          <h3 className="mb-1.5 text-[13px] font-semibold">Owner decisions</h3>
          <ul className="space-y-1">
            {(Object.keys(RING) as (keyof typeof RING)[]).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: RING[k] }} aria-hidden="true" />
                {k === "pending" ? "Waiting" : k === "approved" ? "Approved" : k === "objected" ? "Objected" : "Asked for time"}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
