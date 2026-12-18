import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PageHeader, EmptyState } from "@/components/ui-bits";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Dep {
  id: string;
  note: string;
  target_field_id: string | null;
  target_value_id: string | null;
  target_asset_id: string | null;
  consumer: { id: string; name: string; type: string; owner: { display_name: string } | null } | null;
}
interface Field {
  id: string;
  name: string;
  data_type: string;
  is_present: boolean;
  field_values: { id: string; value: string }[];
}
interface Table {
  id: string;
  name: string;
  schema_name: string | null;
  asset_fields: Field[];
}

export default async function ExplorerPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { supabase } = await requireUser();
  const [tablesRes, depsRes] = await Promise.all([
    supabase.from("data_assets").select("id, name, schema_name, asset_fields(id, name, data_type, is_present, field_values(id, value))").eq("type", "table").order("name"),
    supabase.from("dependencies").select("id, note, target_field_id, target_value_id, target_asset_id, consumer:data_assets!consumer_asset_id(id, name, type, owner:profiles(display_name))"),
  ]);
  const tables = (tablesRes.data ?? []) as unknown as Table[];
  const deps = (depsRes.data ?? []) as unknown as Dep[];

  const needle = q.trim().toLowerCase();
  const valueToField = new Map<string, string>();
  for (const t of tables) for (const f of t.asset_fields) for (const v of f.field_values) valueToField.set(v.id, f.id);

  const watchers = (t: Table) => deps.filter((d) => d.target_asset_id === t.id);
  const onField = (f: Field) =>
    deps.filter((d) => d.target_field_id === f.id || (d.target_value_id && valueToField.get(d.target_value_id) === f.id));
  const valueLabel = (d: Dep, f: Field) => (d.target_value_id ? f.field_values.find((v) => v.id === d.target_value_id)?.value : null);

  const matches = (t: Table) =>
    !needle ||
    t.name.toLowerCase().includes(needle) ||
    t.asset_fields.some((f) => f.name.toLowerCase().includes(needle)) ||
    [...watchers(t), ...t.asset_fields.flatMap(onField)].some((d) => d.consumer?.name.toLowerCase().includes(needle));

  const shown = tables.filter(matches);

  return (
    <>
      <PageHeader title="Dependency Explorer" description="See who depends on each table, field and value, based on registered dependencies." />
      <form className="mb-6 flex gap-2" action="/explorer">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search a table, field or report/script name"
          className="h-9 w-full max-w-md rounded-lg border bg-background px-3 text-sm"
        />
        <button className="h-9 rounded-lg bg-primary px-4 text-sm text-primary-foreground">Search</button>
        {q && (
          <Link href="/explorer" className="flex h-9 items-center px-2 text-sm text-muted-foreground">
            Clear
          </Link>
        )}
      </form>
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
                  ? `Watched as a whole by: ${watchers(t).map((d) => `${d.consumer?.name} (${d.consumer?.owner?.display_name ?? "—"})`).join(", ")}`
                  : "No whole-table watchers"}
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
                          {d.consumer?.name}
                          {valueLabel(d, f) ? ` · “${valueLabel(d, f)}”` : ""}
                          {d.consumer?.owner ? ` — ${d.consumer.owner.display_name}` : ""}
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
