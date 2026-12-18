import { requireUser } from "@/lib/auth";
import { ROLE_LABELS, type Profile } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader, fmtDate } from "@/components/ui-bits";
import { RoleSelect } from "./role-select";

export default async function PeoplePage() {
  const { supabase, me } = await requireUser();
  if (me.role !== "data_owner") {
    return (
      <>
        <PageHeader title="People" />
        <EmptyState title="Only data owners can manage people" />
      </>
    );
  }
  const { data } = await supabase.from("profiles").select("id, display_name, role_title, role, created_at").order("display_name");
  const people = (data ?? []) as (Profile & { created_at: string })[];

  return (
    <>
      <PageHeader title="People" description="Everyone who has an account. New accounts start as business users; promote someone to data owner here." />
      <Card>
        <CardContent>
          <ul className="divide-y text-sm">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-medium">
                    {p.display_name} {p.id === me.id && <Badge variant="outline">you</Badge>}
                  </div>
                  <div className="text-[12.5px] text-muted-foreground">
                    {p.role_title} · {ROLE_LABELS[p.role]} · joined {fmtDate(p.created_at)}
                  </div>
                </div>
                <RoleSelect userId={p.id} role={p.role} label={p.display_name} />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
