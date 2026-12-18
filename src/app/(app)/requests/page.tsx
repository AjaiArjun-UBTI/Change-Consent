import { requireUser } from "@/lib/auth";
import { RequestCard, REQUEST_SELECT, type RequestRow } from "@/components/request-card";
import { RequestForm, type RequestField } from "@/components/request-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui-bits";

export default async function RequestsPage() {
  const { supabase, me } = await requireUser();
  const isOwner = me.role === "data_owner";

  const [reqRes, tablesRes] = await Promise.all([
    supabase.from("change_requests").select(REQUEST_SELECT).order("created_at", { ascending: false }),
    isOwner
      ? Promise.resolve({ data: [] })
      : supabase.from("data_assets").select("name, schema_name, asset_fields(id, name, is_present, field_values(id, value, is_present))").eq("type", "table").eq("is_present", true),
  ]);
  const rows = (reqRes.data ?? []) as unknown as RequestRow[];

  const tables = (tablesRes.data ?? []) as unknown as {
    name: string;
    schema_name: string | null;
    asset_fields: { id: string; name: string; is_present: boolean; field_values: { id: string; value: string; is_present: boolean }[] }[];
  }[];
  const fields: RequestField[] = tables
    .flatMap((t) =>
      t.asset_fields
        .filter((f) => f.is_present)
        .map((f) => ({
          id: f.id,
          label: [t.schema_name, t.name, f.name].filter(Boolean).join("."),
          values: f.field_values.filter((v) => v.is_present).map((v) => ({ id: v.id, value: v.value })),
        })),
    )
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <>
      <PageHeader
        title="Change requests"
        description={
          isOwner
            ? "Requests from business users. Turn one into a pre-filled draft proposal, or decline it with a reason."
            : "Ask the data owners for a change. They decide whether to propose it."
        }
      />
      {!isOwner && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Request a change</CardTitle>
          </CardHeader>
          <CardContent>
            <RequestForm fields={fields} />
          </CardContent>
        </Card>
      )}
      {rows.length === 0 && <EmptyState title={isOwner ? "No requests yet" : "You have not requested anything yet"} />}
      <div className="space-y-4">
        {rows.map((r) => (
          <RequestCard key={r.id} r={r} owner={isOwner} />
        ))}
      </div>
    </>
  );
}
