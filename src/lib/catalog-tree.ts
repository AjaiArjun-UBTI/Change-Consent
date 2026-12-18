import type { SupabaseClient } from "@supabase/supabase-js";

export interface TreeColumn {
  name: string;
  dataType: string;
  values: string[];
}
export interface TreeTable {
  name: string;
  columns: TreeColumn[];
}
export type CatalogTree = TreeTable[];

/** The sales catalog (present tables, columns and enum values) as a plain tree for the registration dialog. */
export async function loadCatalogTree(supabase: SupabaseClient): Promise<CatalogTree> {
  const { data } = await supabase
    .from("data_assets")
    .select("name, asset_fields(name, data_type, is_present, field_values(value, is_present))")
    .eq("type", "table")
    .eq("is_present", true)
    .order("name");
  const rows = (data ?? []) as unknown as {
    name: string;
    asset_fields: { name: string; data_type: string; is_present: boolean; field_values: { value: string; is_present: boolean }[] }[];
  }[];
  return rows.map((t) => ({
    name: t.name,
    columns: t.asset_fields
      .filter((f) => f.is_present)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => ({
        name: f.name,
        dataType: f.data_type,
        values: f.field_values.filter((v) => v.is_present).map((v) => v.value).sort(),
      })),
  }));
}
