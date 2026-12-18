"use client";

import { useRouter } from "next/navigation";
import { convertChangeRequest, declineChangeRequest } from "@/lib/actions";
import { ActionButton } from "@/components/action-button";

export function RequestActions({ id }: { id: string }) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap gap-2">
      <ActionButton
        run={() => convertChangeRequest(id)}
        onSuccess={(draftId) => router.push(`/proposals/new?draft=${draftId}`)}
      >
        Turn into proposal
      </ActionButton>
      <ActionButton
        variant="outline"
        run={async () => {
          const reason = window.prompt("Why are you declining this request?") ?? "";
          if (!reason.trim()) return { ok: false, error: "A reason is required to decline" };
          return declineChangeRequest(id, reason);
        }}
      >
        Decline
      </ActionButton>
    </div>
  );
}
