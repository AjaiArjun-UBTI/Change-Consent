"use client";

import { ActionButton } from "@/components/action-button";
import { markAllNotificationsRead, markNotificationRead } from "@/lib/actions";

export function MarkReadButton({ id }: { id: string }) {
  return (
    <ActionButton variant="ghost" size="xs" run={() => markNotificationRead(id)}>
      Mark read
    </ActionButton>
  );
}

export function MarkAllReadButton() {
  return (
    <ActionButton variant="outline" run={markAllNotificationsRead}>
      Mark all read
    </ActionButton>
  );
}
