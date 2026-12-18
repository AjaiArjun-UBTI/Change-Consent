import type { Edge, Node } from "@xyflow/react";

export type ConsumerType = "report" | "dashboard" | "sql_script" | "pipeline" | "application";
export type Decision = "pending" | "approved" | "objected" | "time_requested";

export interface GValue {
  id: string;
  value: string;
  present: boolean;
}
export interface GColumn {
  id: string;
  name: string;
  dataType: string;
  present: boolean;
  values: GValue[];
}
export interface GTable {
  id: string;
  name: string;
  present: boolean;
  columns: GColumn[];
}
export interface GConsumer {
  id: string;
  name: string;
  type: string;
  ownerId: string;
  ownerName: string;
}
export interface GDep {
  id: string;
  consumerId: string;
  tableId: string | null;
  fieldId: string | null;
  valueId: string | null;
  note: string;
}
export interface GProposal {
  id: string;
  title: string;
  status: string;
  fieldId: string;
  valueId: string | null;
}
/** Set when the map is opened for one proposal: its target and each affected consumer's owner decision. */
export interface GFocus {
  proposalId: string;
  title: string;
  status: string;
  fieldId: string;
  valueId: string | null;
  consumers: { consumerId: string; decision: Decision }[];
}
export interface GraphData {
  tables: GTable[];
  consumers: GConsumer[];
  deps: GDep[];
  proposals: GProposal[];
  meId: string;
  focus: GFocus | null;
}

export type SelKind = "consumer" | "table" | "column" | "value";
export interface Selection {
  kind: SelKind;
  id: string;
}
export interface ViewState {
  expanded: Set<string>;
  selected: Selection | null;
  q: string;
  onlyMine: boolean;
}

export interface Callbacks {
  select: (s: Selection) => void;
  toggle: (columnId: string) => void;
}

export interface ConsumerNodeData extends Record<string, unknown> {
  consumer: GConsumer;
  dim: boolean;
  selected: boolean;
  mine: boolean;
  ring: string | null;
  uses: number;
  select: Callbacks["select"];
}
export interface TableRowData {
  kind: "column" | "value";
  id: string;
  label: string;
  dataType: string | null;
  present: boolean;
  indent: boolean;
  expandable: boolean;
  expanded: boolean;
  used: boolean;
  dim: boolean;
  selected: boolean;
  target: boolean;
}
export interface TableNodeData extends Record<string, unknown> {
  table: GTable;
  rows: TableRowData[];
  dim: boolean;
  selected: boolean;
  used: boolean;
  target: boolean;
  select: Callbacks["select"];
  toggle: Callbacks["toggle"];
}

export const ROW_H = 26;
export const HEADER_H = 40;
const CONSUMER_H = 68;
const GAP = 16;
const TABLE_GAP = 28;
const TABLE_X = 520;
export const TEAL = "#0f6b75";
export const RING: Record<Decision, string> = { pending: "#9aa3af", approved: "#16a34a", objected: "#dc2626", time_requested: "#d97706" };

const has = (s: string, q: string) => s.toLowerCase().includes(q);

/** Where a dependency points: the table header, a column row or a value row. */
interface Lookup {
  columnOf: Map<string, { table: GTable; column: GColumn }>;
  valueOf: Map<string, { table: GTable; column: GColumn; value: GValue }>;
  tableById: Map<string, GTable>;
}
function lookup(tables: GTable[]): Lookup {
  const columnOf = new Map<string, { table: GTable; column: GColumn }>();
  const valueOf = new Map<string, { table: GTable; column: GColumn; value: GValue }>();
  const tableById = new Map<string, GTable>();
  for (const t of tables) {
    tableById.set(t.id, t);
    for (const c of t.columns) {
      columnOf.set(c.id, { table: t, column: c });
      for (const v of c.values) valueOf.set(v.id, { table: t, column: c, value: v });
    }
  }
  return { columnOf, valueOf, tableById };
}

/** The table a dependency points into, plus the exact row handle it should connect to. */
function targetOf(d: GDep, lk: Lookup, expanded: Set<string>): { tableId: string; handle: string; present: boolean } | null {
  if (d.tableId) {
    const t = lk.tableById.get(d.tableId);
    return t ? { tableId: t.id, handle: `h-t-${t.id}`, present: t.present } : null;
  }
  if (d.fieldId) {
    const c = lk.columnOf.get(d.fieldId);
    return c ? { tableId: c.table.id, handle: `h-c-${c.column.id}`, present: c.column.present && c.table.present } : null;
  }
  if (d.valueId) {
    const v = lk.valueOf.get(d.valueId);
    if (!v) return null;
    const handle = expanded.has(v.column.id) ? `h-v-${v.value.id}` : `h-c-${v.column.id}`;
    return { tableId: v.table.id, handle, present: v.value.present && v.column.present && v.table.present };
  }
  return null;
}

/** Dependencies that would be hit by a change to the selected item (same idea as the impact rule). */
export function depsAffectedBy(sel: Selection, data: GraphData, lk: Lookup): Set<string> {
  const out = new Set<string>();
  for (const d of data.deps) {
    if (sel.kind === "consumer") {
      if (d.consumerId === sel.id) out.add(d.id);
      continue;
    }
    const tableOfDep = d.tableId ?? (d.fieldId ? lk.columnOf.get(d.fieldId)?.table.id : d.valueId ? lk.valueOf.get(d.valueId)?.table.id : undefined);
    if (sel.kind === "table") {
      if (tableOfDep === sel.id) out.add(d.id);
    } else if (sel.kind === "column") {
      const col = lk.columnOf.get(sel.id);
      if (!col) continue;
      const depCol = d.fieldId ?? (d.valueId ? lk.valueOf.get(d.valueId)?.column.id : undefined);
      if (d.tableId === col.table.id || depCol === sel.id) out.add(d.id);
    } else {
      const v = lk.valueOf.get(sel.id);
      if (!v) continue;
      if (d.tableId === v.table.id || d.fieldId === v.column.id || d.valueId === sel.id) out.add(d.id);
    }
  }
  return out;
}

export function buildGraph(data: GraphData, view: ViewState, cb: Callbacks): { nodes: Node[]; edges: Edge[] } {
  const lk = lookup(data.tables);
  const q = view.q.trim().toLowerCase();
  const tableIndex = new Map(data.tables.map((t, i) => [t.id, i]));

  // What is highlighted: the selection if there is one, else the proposal being shown.
  let activeDeps: Set<string> | null = null;
  const activeRows = new Set<string>();
  let activeConsumers: Set<string> | null = null;
  const focusTarget: Selection | null = data.focus
    ? data.focus.valueId
      ? { kind: "value", id: data.focus.valueId }
      : { kind: "column", id: data.focus.fieldId }
    : null;
  const lead = view.selected ?? focusTarget;
  if (lead) {
    activeDeps = depsAffectedBy(lead, data, lk);
    if (!view.selected && data.focus) {
      const ids = new Set(data.focus.consumers.map((c) => c.consumerId));
      activeDeps = new Set([...activeDeps].filter((id) => ids.has(data.deps.find((d) => d.id === id)?.consumerId ?? "")));
      activeConsumers = ids;
    } else {
      activeConsumers = new Set(data.deps.filter((d) => activeDeps!.has(d.id)).map((d) => d.consumerId));
    }
    if (lead.kind === "consumer") {
      for (const d of data.deps.filter((x) => activeDeps!.has(x.id))) {
        const t = targetOf(d, lk, view.expanded);
        if (t) activeRows.add(t.handle);
      }
    } else {
      activeRows.add(lead.kind === "table" ? `h-t-${lead.id}` : lead.kind === "column" ? `h-c-${lead.id}` : `h-v-${lead.id}`);
    }
  }

  // Consumers: left column, ordered by the first table they use so lines cross as little as possible.
  const firstTable = (id: string) => {
    let best = Number.MAX_SAFE_INTEGER;
    for (const d of data.deps.filter((x) => x.consumerId === id)) {
      const t = targetOf(d, lk, view.expanded);
      if (t) best = Math.min(best, tableIndex.get(t.tableId) ?? best);
    }
    return best;
  };
  const consumers = [...data.consumers].sort((a, b) => firstTable(a.id) - firstTable(b.id) || a.name.localeCompare(b.name));

  const nodes: Node[] = [];
  consumers.forEach((c, i) => {
    const mine = c.ownerId === data.meId;
    const matches = !q || has(c.name, q) || has(c.ownerName, q);
    const dim =
      (q !== "" && !matches) ||
      (view.onlyMine && !mine) ||
      (activeConsumers !== null && !activeConsumers.has(c.id)) ||
      false;
    const ring = data.focus?.consumers.find((x) => x.consumerId === c.id)?.decision;
    const data_: ConsumerNodeData = {
      consumer: c,
      dim,
      selected: view.selected?.kind === "consumer" && view.selected.id === c.id,
      mine,
      ring: ring ? RING[ring] : null,
      uses: data.deps.filter((d) => d.consumerId === c.id).length,
      select: cb.select,
    };
    nodes.push({ id: `c:${c.id}`, type: "consumer", position: { x: 0, y: i * (CONSUMER_H + GAP) }, data: data_, draggable: false, selectable: false });
  });

  // Rows with at least one dependency pointing at them.
  const usedHandles = new Set<string>();
  for (const d of data.deps) {
    const t = targetOf(d, lk, view.expanded);
    if (t) usedHandles.add(t.handle);
  }

  let y = 0;
  for (const t of data.tables) {
    const tableMatch = !q || has(t.name, q);
    const rows: TableRowData[] = [];
    for (const c of t.columns) {
      const colMatch = tableMatch || has(c.name, q) || c.values.some((v) => has(v.value, q));
      const expanded = view.expanded.has(c.id);
      rows.push({
        kind: "column",
        id: c.id,
        label: c.name,
        dataType: c.dataType,
        present: c.present && t.present,
        indent: false,
        expandable: c.values.length > 0,
        expanded,
        used: usedHandles.has(`h-c-${c.id}`),
        dim: (q !== "" && !colMatch) || (activeRows.size > 0 && !activeRows.has(`h-c-${c.id}`) && lead?.kind === "consumer"),
        selected: view.selected?.kind === "column" && view.selected.id === c.id,
        target: focusTarget?.kind === "column" && focusTarget.id === c.id,
      });
      if (expanded) {
        for (const v of c.values) {
          rows.push({
            kind: "value",
            id: v.id,
            label: v.value,
            dataType: null,
            present: v.present && c.present && t.present,
            indent: true,
            expandable: false,
            expanded: false,
            used: usedHandles.has(`h-v-${v.id}`),
            dim: (q !== "" && !(tableMatch || has(c.name, q) || has(v.value, q))) || (activeRows.size > 0 && !activeRows.has(`h-v-${v.id}`) && lead?.kind === "consumer"),
            selected: view.selected?.kind === "value" && view.selected.id === v.id,
            target: focusTarget?.kind === "value" && focusTarget.id === v.id,
          });
        }
      }
    }
    const anyMatch = !q || tableMatch || rows.some((r) => !r.dim);
    const data_: TableNodeData = {
      table: t,
      rows,
      dim: (q !== "" && !anyMatch) || (lead?.kind === "consumer" && activeRows.size > 0 && !activeRows.has(`h-t-${t.id}`) && !rows.some((r) => !r.dim)),
      selected: view.selected?.kind === "table" && view.selected.id === t.id,
      used: usedHandles.has(`h-t-${t.id}`),
      target: false,
      select: cb.select,
      toggle: cb.toggle,
    };
    nodes.push({ id: `t:${t.id}`, type: "table", position: { x: TABLE_X, y }, data: data_, draggable: false, selectable: false });
    y += HEADER_H + rows.length * ROW_H + 8 + TABLE_GAP;
  }

  const edges: Edge[] = [];
  for (const d of data.deps) {
    const t = targetOf(d, lk, view.expanded);
    if (!t) continue;
    const consumerDim = nodes.find((n) => n.id === `c:${d.consumerId}`)?.data as ConsumerNodeData | undefined;
    if (!consumerDim) continue;
    const active = activeDeps ? activeDeps.has(d.id) : true;
    const colour = t.present ? TEAL : "#dc2626";
    edges.push({
      id: `e:${d.id}`,
      source: `c:${d.consumerId}`,
      sourceHandle: "out",
      target: `t:${t.tableId}`,
      targetHandle: t.handle,
      type: "default",
      selectable: false,
      zIndex: activeDeps && active ? 10 : 0,
      style: {
        stroke: colour,
        strokeWidth: activeDeps && active ? 2.6 : 1.6,
        strokeDasharray: d.tableId ? "6 4" : undefined,
        opacity: consumerDim.dim || !active ? 0.12 : 1,
      },
    });
  }
  return { nodes, edges };
}
