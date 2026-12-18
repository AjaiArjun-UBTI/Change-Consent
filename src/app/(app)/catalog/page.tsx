import { requireUser } from "@/lib/auth";
import type { AssetField, DataAsset, Dependency, FieldValue } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui-bits";
import { DeleteDependencyButton, GuardControl, RegisterAssetForm, RegisterDependencyForm, SyncButton, type FieldOption } from "./catalog-client";

type TableAsset = DataAsset & { owner: { display_name: string } | null; asset_fields: (AssetField & { field_values: FieldValue[] })[] };
type Consumer = DataAsset & { owner: { display_name: string } | null; dependencies: Dependency[] };

export default async function CatalogPage() {
  const { supabase, me } = await requireUser();

  const [tablesRes, consumersRes, guardRes] = await Promise.all([
    supabase
      .from("data_assets")
      .select("*, owner:profiles(display_name), asset_fields(*, field_values(*))")
      .eq("type", "table")
      .order("name"),
    supabase
      .from("data_assets")
      .select("*, owner:profiles(display_name), dependencies!consumer_asset_id(*)")
      .neq("type", "table")
      .order("name"),
    supabase.from("guard_settings").select("mode").maybeSingle(),
  ]);
  const guardMode = (guardRes.data?.mode as string | undefined) ?? "off";
  const loadError = tablesRes.error?.message ?? consumersRes.error?.message ?? null;
  const tables = (tablesRes.data ?? []) as unknown as TableAsset[];
  const consumers = (consumersRes.data ?? []) as unknown as Consumer[];

  const fieldLabel = new Map<string, string>();
  const valueLabel = new Map<string, string>();
  const options: FieldOption[] = [];
  const tableLabel = new Map<string, string>();
  for (const t of tables) {
    tableLabel.set(t.id, [t.schema_name, t.name].filter(Boolean).join("."));
    for (const f of [...t.asset_fields].sort((a, b) => a.name.localeCompare(b.name))) {
      const label = [t.schema_name, t.name, f.name].filter(Boolean).join(".");
      fieldLabel.set(f.id, label);
      for (const v of f.field_values) valueLabel.set(v.id, `${label} = ${v.value}`);
      if (f.is_present) {
        options.push({ id: f.id, label, values: f.field_values.filter((v) => v.is_present).map((v) => ({ id: v.id, value: v.value })) });
      }
    }
  }

  const canSync = me.role === "data_owner";
  const mine = consumers.filter((c) => c.owner_id === me.id).map((c) => ({ id: c.id, name: c.name }));

  return (
    <>
      <PageHeader
        title="Data Catalog"
        description="Tables, fields and values are extracted from the database, not typed in. Reports, dashboards, SQL scripts and pipelines are registered by their owners."
        actions={canSync ? <SyncButton /> : undefined}
      />

      {loadError && (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          Could not load the catalog: {loadError}
        </p>
      )}

      {canSync && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Database guard</CardTitle>
            <CardDescription>
              Catches ALTER/DROP changes to the <code>sales</code> schema made directly in the database without an Approved proposal.
              “Block” refuses the statement; “Log” allows it and notifies affected owners.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <GuardControl mode={guardMode} canEdit />
          </CardContent>
        </Card>
      )}

      <section aria-labelledby="tables-h" className="space-y-4">
        <h2 id="tables-h" className="text-lg font-medium">
          Monitored data (schema <code>sales</code>)
        </h2>
        {tables.length === 0 && (
          <EmptyState title="The catalog is empty" hint="A data owner can run “Sync metadata” to extract tables, fields and values." />
        )}
        {tables.map((t) => (
          <Card key={t.id}>
            <CardHeader>
              <CardTitle>
                {t.schema_name}.{t.name}{" "}
                {!t.is_present && <Badge variant="destructive">no longer in database</Badge>}
              </CardTitle>
              <CardDescription>Owner: {t.owner?.display_name ?? "—"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[...t.asset_fields]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((f) => (
                  <div key={f.id} className="text-sm">
                    <div className={f.is_present ? "" : "text-muted-foreground line-through"}>
                      <span className="font-medium">{f.name}</span>{" "}
                      <span className="text-muted-foreground">{f.data_type}</span>
                    </div>
                    {f.field_values.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {f.field_values.map((v) => (
                          <Badge key={v.id} variant={v.is_present ? "secondary" : "outline"} className={v.is_present ? "" : "line-through"}>
                            {v.value}
                            {!v.is_present && " (removed)"}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-labelledby="consumers-h" className="mt-8 space-y-4">
        <h2 id="consumers-h" className="text-lg font-medium">
          Reports and dashboards
        </h2>
        <p className="text-sm text-muted-foreground">
          Dependencies listed here were registered by their owners. Ripple does not discover dependencies on its own.
        </p>
        {consumers.length === 0 && <EmptyState title="No reports or dashboards registered yet" />}
        {consumers.map((c) => (
          <Card key={c.id}>
            <CardHeader>
              <CardTitle>
                {c.name} <Badge variant="outline">{c.type}</Badge>
              </CardTitle>
              <CardDescription>
                Owner: {c.owner?.display_name ?? "—"} · {c.source_name}
                {c.description ? ` · ${c.description}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {c.dependencies.length === 0 ? (
                <p className="text-sm text-muted-foreground">No dependencies registered.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {c.dependencies.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate">
                          {d.target_asset_id
                            ? tableLabel.get(d.target_asset_id)
                            : d.target_value_id
                              ? valueLabel.get(d.target_value_id)
                              : fieldLabel.get(d.target_field_id ?? "")}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {d.target_asset_id ? "Whole table (any change)" : d.target_value_id ? "Specific value (exact match)" : "Whole field (broad match)"}
                          {d.note ? ` · ${d.note}` : ""}
                        </div>
                      </div>
                      {c.owner_id === me.id && <DeleteDependencyButton id={d.id} />}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-labelledby="register-h" className="mt-8 space-y-6">
        <h2 id="register-h" className="text-lg font-medium">
          Register what you use
        </h2>
        <Card>
          <CardHeader>
            <CardTitle>1. Add a report or dashboard you own</CardTitle>
          </CardHeader>
          <CardContent>
            <RegisterAssetForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>2. Tell Ripple which data it depends on</CardTitle>
            <CardDescription>Pick from the catalog; no schema knowledge needed.</CardDescription>
          </CardHeader>
          <CardContent>
            <RegisterDependencyForm myAssets={mine} fields={options} tables={tables.filter((t) => t.is_present).map((t) => ({ id: t.id, label: tableLabel.get(t.id) ?? t.name }))} />
          </CardContent>
        </Card>
      </section>
    </>
  );
}
