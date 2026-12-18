"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { selectClass } from "@/components/ui-bits";
import { signInDemo } from "@/lib/actions";

export function LoginForm({ users }: { users: { email: string; displayName: string; roleTitle: string }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-4 rounded-[14px] border bg-card p-5"
      action={(fd) =>
        start(async () => {
          setError(null);
          const res = await signInDemo(fd);
          if (res && !res.ok) setError(res.error);
        })
      }
    >
      <div className="space-y-2">
        <Label htmlFor="email">Sign in as</Label>
        <select id="email" name="email" className={selectClass} defaultValue={users[0].email}>
          {users.map((u) => (
            <option key={u.email} value={u.email}>
              {u.displayName} — {u.roleTitle}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
