import { requireUser } from "@/lib/auth";
import { signOut } from "@/lib/actions";
import { ROLE_LABELS } from "@/lib/types";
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

  const initials = me.display_name
    .split(" ")
    .map((w: string) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-col gap-6 bg-sidebar px-3.5 py-5 md:sticky md:top-0 md:h-screen md:w-58 md:shrink-0">
        <div className="flex items-center gap-2.5 px-2">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="3.2" fill="#5CC8D2" />
            <circle cx="14" cy="14" r="7.5" fill="none" stroke="#5CC8D2" strokeWidth="1.6" opacity=".75" />
            <circle cx="14" cy="14" r="12" fill="none" stroke="#5CC8D2" strokeWidth="1.4" opacity=".4" />
          </svg>
          <span className="text-[19px] font-semibold tracking-tight text-white">Ripple</span>
        </div>
        <Nav counts={{ inbox: inbox ?? 0, unread: unread ?? 0 }} isOwner={me.role === "data_owner"} />
        <div className="mt-auto rounded-xl bg-[#1c222b] p-2.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-[13px] font-semibold text-sidebar-primary-foreground">
              {initials}
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[13px] font-medium text-white">{me.display_name}</span>
              <span className="truncate text-xs text-[#aeb5c0]">
                {me.role_title} · {ROLE_LABELS[me.role]}
              </span>
            </span>
          </div>
          <form action={signOut} className="mt-2.5">
            <Button type="submit" variant="outline" size="sm" className="w-full border-white/15 bg-transparent text-[#c9ced6] hover:bg-white/10 hover:text-white">
              Switch user
            </Button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-7 pb-14 md:px-10">{children}</main>
    </div>
  );
}
