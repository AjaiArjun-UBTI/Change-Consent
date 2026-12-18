import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { AssetField, ChangeProposal, DataAsset, DraftInput, FieldValue } from "@/lib/types";
import { EmptyState, PageHeader } from "@/components/ui-bits";
import { ProposalWizard, type WizardField } from "./wizard";

type TableAsset = DataAsset & { asset_fields: (AssetField & { field_values: FieldValue[] })[] };

export default async function NewProposalPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const { supabase, me } = await requireUser();
  const { draft: draftId } = await searchParams;
  if (me.role !== "data_owner") {
    return (
      <>
        <PageHeader title="New change proposal" />
        <EmptyState title="Only data owners can propose changes" hint="You can still register what you depend on in the Catalog and respond to changes in your inbox." />
      </>
    );
  }

  const { data } = await supabase
    .from("data_assets")
    .select("*, asset_fields(*, field_values(*))")
    .eq("type", "table")
    .eq("is_present", true);

  const fields: WizardField[] = ((data ?? []) as unknown as TableAsset[]).flatMap((t) =>
    t.asset_fields
      .filter((f) => f.is_present)
      .map((f) => ({
        id: f.id,
        label: [t.schema_name, t.name, f.name].filter(Boolean).join("."),
        dataType: f.data_type,
        values: f.field_values.filter((v) => v.is_present).map((v) => ({ id: v.id, value: v.value })),
      })),
  ).sort((a, b) => a.label.localeCompare(b.label));

  let draft: (DraftInput & { id: string }) | null = null;
  if (draftId) {
    const { data: p } = await supabase.from("change_proposals").select("*").eq("id", draftId).maybeSingle();
    const row = p as ChangeProposal | null;
    if (!row || row.proposer_id !== me.id || row.status !== "draft") notFound();
    draft = {
      id: row.id,
      title: row.title,
      target_field_id: row.target_field_id,
      target_value_id: row.target_value_id,
      change_type: row.change_type,
      current_definition: row.current_definition,
      proposed_definition: row.proposed_definition,
      reason: row.reason,
      proposed_implementation_date: row.proposed_implementation_date ?? "",
      approval_deadline: row.approval_deadline ?? "",
      implementation_notes: row.implementation_notes,
      proposed_name: row.proposed_name ?? "",
      proposed_data_type: row.proposed_data_type ?? "",
    };
  }

  return (
    <>
      <PageHeader
        title={draft ? "Continue draft" : "New change proposal"}
        description="Choose what you want to change, see who depends on it, then ask them to approve."
      />
      <ProposalWizard fields={fields} meId={me.id} draft={draft} />
    </>
  );
}
