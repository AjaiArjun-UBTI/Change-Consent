import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { loadCatalogTree } from "@/lib/catalog-tree";
import { PageHeader, EmptyState } from "@/components/ui-bits";
import { RegisterButton } from "@/components/register-dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Decision, GFocus, GraphData } from "./build-graph";
import { ExplorerGraphLoader } from "./explorer-graph-loader";

interface Field {
  id: string;
  name: string;
  data_type: string;
  is_present: boolean;
  field_values: { id: string; value: string; is_present: boolean }[];
}
interface Table {
  id: string;
  name: string;
  schema_name: string | null;
  is_present: boolean;
  asset_fields: Field[];
}
interface ConsumerRow {
  id: string;
  name: string;
  type: string;
  owner_id: string;
  owner: { display_name: string } | null;
}
interface DepRow {
  id: string;
  note: string;
  consumer_asset_id: string;
  target_field_id: string | null;
  target_value_id: string | null;
  target_asset_id: string | null;
}

export default async function ExplorerPage({ searchParams }: { searchParams: Promise<{ q?: string; view?: string; proposal?: string }> }) {
  const { q = "", view = "map", proposal } = await searchParams;
  const { supabase, me } = await requireUser();

  const [tablesRes, consumersRes, depsRes, pendingRes, tree] = await Promise.all([
    supabase
      .from("data_assets")
      .select("id, name, schema_name, is_present, asset_fields(id, name, data_type, is_present, field_values(id, value, is_present))")
      .eq("type", "table")
      .order("name"),
    supabase.from("data_assets").select("id, name, type, owner_id, owner:profiles(display_name)").neq("type", "table").order("name"),
    supabase.from("dependencies").select("id, note, consumer_asset_id, target_field_id, target_value_id, target_asset_id"),
    supabase.from("change_proposals").select("id, title, status, target_field_id, target_value_id").in("status", ["pending_approval", "blocked"]),
    loadCatalogTree(supabase),
  ]);
  const tables = (tablesRes.data ?? []) as unknown as Table[];
  const consumers = (consumersRes.data ?? []) as unknown as ConsumerRow[];
  const deps = (depsRes.data ?? []) as unknown as DepRow[];
  const pending = (pendingRes.data ?? []) as unknown as { id: string; title: string; status: string; target_field_id: string; target_value_id: string | null }[];
  const loadError = tablesRes.error?.message ?? consumersRes.error?.message ?? depsRes.error?.message ?? null;

  // A proposal opened on the map: its target and every affected consumer with the owner's decision.
  let focus: GFocus | null = null;
  if (proposal) {
    const { data: p } = await supabase
      .from("change_proposals")
      .select("id, title, status, change_type, target_field_id, target_value_id")
      .eq("id", proposal)
      .maybeSingle();
    if (p) {
      const row = p as { id: string; title: string; status: string; change_type: string; target_field_id: string; target_value_id: string | null };
      let owners: { consumerId: string; ownerId: string }[] = [];
      if (row.status === "draft") {
        const { data: live } = await supabase.rpc("impact_for_target", { p_field: row.target_field_id, p_value: row.target_value_id, p_type: row.change_type });
        owners = ((live ?? []) as { consumer_asset_id: string; owner_id: string }[]).map((r) => ({ consumerId: r.consumer_asset_id, ownerId: r.owner_id }));
      } else {
        const { data: snap } = await supabase.from("change_impacts").select("consumer_asset_id, owner_id").eq("proposal_id", row.id);
        owners = ((snap ?? []) as { consumer_asset_id: string; owner_id: string }[]).map((r) => ({ consumerId: r.consumer_asset_id, ownerId: r.owner_id }));
      }
      const { data: reqs } = await supabase.from("approval_requests").select("approver_id, status").eq("proposal_id", row.id);
      const decisionOf = new Map(((reqs ?? []) as { approver_id: string; status: Decision }[]).map((r) => [r.approver_id, r.status]));
      focus = {
        proposalId: row.id,
        title: row.title,
        status: row.status,
        fieldId: row.target_field_id,
        valueId: row.target_value_id,
        consumers: [...new Map(owners.map((o) => [o.consumerId, o])).values()].map((o) => ({
          consumerId: o.consumerId,
          decision: decisionOf.get(o.ownerId) ?? "pending",
        })),
      };
    }
  }

  const needle = q.trim().toLowerCase();
  const consumerById = new Map(consumers.map((c) => [c.id, c]));
  const noneRegistered = consumers.length === 0;
  const href = (v: string) => `/explorer?view=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}${proposal ? `&proposal=${proposal}` : ""}`;

  const header = (
    <>
      <PageHeader title="Dependency Explorer" description="Who is affected if this changes? Tables and columns on the right, what uses them on the left." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <form className="flex flex-1 gap-2" action="/explorer">
          <input type="hidden" name="view" value={view} />
          {proposal && <input type="hidden" name="proposal" value={proposal} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Search a table, column, value or name"
            className="h-9 w-full max-w-md rounded-lg border bg-background px-3 text-sm"
          />
          <button className="h-9 rounded-lg bg-primary px-4 text-sm text-primary-foreground">Search</button>
          {(q || proposal) && (
            <Link href={`/explorer?view=${view}`} className="flex h-9 items-center px-2 text-sm text-muted-foreground">
              Clear
            </Link>
          )}
        </form>
        <div role="group" aria-label="View" className="flex overflow-hidden rounded-lg border text-sm">
          {(["map", "list"] as const).map((v) => (
            <Link
              key={v}
              href={href(v)}
              aria-current={view === v ? "true" : undefined}
              className={cn("px-4 py-1.5 capitalize", view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {v}
            </Link>
          ))}
        </div>
      </div>
      {loadError && (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          Could not load the explorer: {loadError}
        </p>
      )}
      {noneRegistered && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#f3d9a4] bg-[#fdf6e7] px-4 py-3 text-sm">
          <span>You haven&apos;t told Ripple what you use, so you won&apos;t be warned about changes.</span>
          <RegisterButton tree={tree} label="Start now" />
        </div>
      )}
    </>
  );

  if (view !== "list") {
    const data: GraphData = {
      tables: tables.map((t) => ({
        id: t.id,
        name: t.name,
        present: t.is_present,
        columns: [...t.asset_fields]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((f) => ({
            id: f.id,
            name: f.name,
            dataType: f.data_type,
            present: f.is_present,
            values: f.field_values.map((v) => ({ id: v.id, value: v.value, present: v.is_present })),
          })),
      })),
      consumers: consumers.map((c) => ({ id: c.id, name: c.name, type: c.type, ownerId: c.owner_id, ownerName: c.owner?.display_name ?? "—" })),
      deps: deps.map((d) => ({
        id: d.id,
        consumerId: d.consumer_asset_id,
        tableId: d.target_asset_id,
        fieldId: d.target_field_id,
        valueId: d.target_value_id,
        note: d.note,
      })),
      proposals: pending.map((p) => ({ id: p.id, title: p.title, status: p.status, fieldId: p.target_field_id, valueId: p.target_value_id })),
      meId: me.id,
      focus,
    };
    return (
      <>
        {header}
        {tables.length === 0 ? <EmptyState title="The catalog is empty" hint="A data owner needs to run “Sync metadata” in the Catalog." /> : <ExplorerGraphLoader data={data} q={q} />}
      </>
    );
  }

  // List view: the same data as cards.
  const valueToField = new Map<string, string>();
  for (const t of tables) for (const f of t.asset_fields) for (const v of f.field_values) valueToField.set(v.id, f.id);
  const consumerName = (d: DepRow) => consumerById.get(d.consumer_asset_id)?.name ?? "";
  const watchers = (t: Table) => deps.filter((d) => d.target_asset_id === t.id);
  const onField = (f: Field) => deps.filter((d) => d.target_field_id === f.id || (d.target_value_id && valueToField.get(d.target_value_id) === f.id));
  const valueLabel = (d: DepRow, f: Field) => (d.target_value_id ? f.field_values.find((v) => v.id === d.target_value_id)?.value : null);
  const matches = (t: Table) =>
    !needle ||
    t.name.toLowerCase().includes(needle) ||
    t.asset_fields.some((f) => f.name.toLowerCase().includes(needle)) ||
    [...watchers(t), ...t.asset_fields.flatMap(onField)].some((d) => consumerName(d).toLowerCase().includes(needle));
  const shown = tables.filter(matches);
  const owner = (d: DepRow) => consumerById.get(d.consumer_asset_id)?.owner?.display_name;

  return (
    <>
      {header}
      {shown.length === 0 && <EmptyState title="Nothing matches" hint="Sync metadata in the Catalog if tables are missing." />}
      <div className="space-y-4">
        {shown.map((t) => (
          <Card key={t.id}>
            <CardHeader>
              <CardTitle>
                {t.schema_name}.{t.name}
              </CardTitle>
              <CardDescription>
                {watchers(t).length > 0
                  ? `Uses the whole table: ${watchers(t).map((d) => `${consumerName(d)} (${owner(d) ?? "—"})`).join(", ")}`
                  : "Nobody uses the whole table"}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y text-sm">
              {[...t.asset_fields].sort((a, b) => a.name.localeCompare(b.name)).map((f) => {
                const ds = onField(f);
                return (
                  <div key={f.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className={`w-44 font-medium ${f.is_present ? "" : "text-muted-foreground line-through"}`}>{f.name}</span>
                    <span className="w-28 text-muted-foreground">{f.data_type}</span>
                    {ds.length === 0 ? (
                      <span className="text-muted-foreground">No direct dependents</span>
                    ) : (
                      ds.map((d) => (
                        <Badge key={d.id} variant="secondary" title={d.note || undefined}>
                          {consumerName(d)}
                          {valueLabel(d, f) ? ` · “${valueLabel(d, f)}”` : ""}
                          {owner(d) ? ` — ${owner(d)}` : ""}
                        </Badge>
                      ))
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
