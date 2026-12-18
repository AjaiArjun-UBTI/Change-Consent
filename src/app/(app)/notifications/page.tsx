import Link from "next/link";
import { requireUser } from "@/lib/auth";
import type { Notification } from "@/lib/types";
import { MarkAllReadButton, MarkReadButton } from "@/components/notification-buttons";
import { EmptyState, PageHeader, fmtDateTime } from "@/components/ui-bits";

export default async function NotificationsPage() {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100);
  const items = (data ?? []) as Notification[];
  const unread = items.filter((n) => !n.read_at).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        description="In-app only. No email is sent."
        actions={unread > 0 ? <MarkAllReadButton /> : undefined}
      />
      {items.length === 0 ? (
        <EmptyState title="No notifications" />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((n) => (
            <li key={n.id} className={`flex items-start justify-between gap-3 px-4 py-3 text-sm ${n.read_at ? "text-muted-foreground" : ""}`}>
              <div>
                {!n.read_at && <span aria-label="Unread" className="mr-2 inline-block size-2 rounded-full bg-primary" />}
                {n.proposal_id ? (
                  <Link href={`/proposals/${n.proposal_id}`} className="hover:underline">
                    {n.message}
                  </Link>
                ) : (
                  n.message
                )}
                <div className="text-xs text-muted-foreground">{fmtDateTime(n.created_at)}</div>
              </div>
              {!n.read_at && <MarkReadButton id={n.id} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
