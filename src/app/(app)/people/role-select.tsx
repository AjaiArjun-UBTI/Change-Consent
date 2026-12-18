"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setUserRole } from "@/lib/actions";
import { selectClass } from "@/components/ui-bits";

export function RoleSelect({ userId, role, label }: { userId: string; role: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <select
        aria-label={`Role for ${label}`}
        className={`${selectClass} w-40`}
        value={role}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            setError(null);
            const res = await setUserRole(userId, e.target.value);
            if (!res.ok) setError(res.error);
            else router.refresh();
          })
        }
      >
        <option value="business_user">Business user</option>
        <option value="data_owner">Data owner</option>
      </select>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
