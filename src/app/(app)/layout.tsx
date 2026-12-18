import { requireUser } from "@/lib/auth";
import { signOut } from "@/lib/actions";
import { Nav } from "@/components/nav";
import { Button } from "@/components/ui/button";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, me } = await requireUser();

  const [{ count: inbox }, { count: unread }] = await Promise.all([
    supabase
      .from("approval_requests")
      .select("id, change_proposals!inner(status)", { count: "exact", head: true })
      .eq("approver_id", me.id)
      .eq("status", "pending")
      .in("change_proposals.status", ["pending_approval", "blocked"]),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col gap-6 px-4 py-4 md:flex-row md:px-6">
      <aside className="md:sticky md:top-4 md:h-[calc(100vh-2rem)] md:w-56 md:shrink-0">
        <div className="mb-4 px-3">
          <div className="text-lg font-semibold tracking-tight">Ripple</div>
          <div className="text-xs text-muted-foreground">Know who depends on your data before you change it.</div>
        </div>
        <Nav counts={{ inbox: inbox ?? 0, unread: unread ?? 0 }} />
        <div className="mt-6 border-t px-3 pt-4">
          <div className="text-sm font-medium">{me.display_name}</div>
          <div className="mb-2 text-xs text-muted-foreground">{me.role_title}</div>
          <form action={signOut}>
            <Button type="submit" variant="outline" size="sm">
              Switch user
            </Button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 pb-12">{children}</main>
    </div>
  );
}
