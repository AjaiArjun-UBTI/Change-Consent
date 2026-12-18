"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInWithEmail, signUpAccount } from "@/lib/actions";
import { cn } from "@/lib/utils";

export function AuthTabs({ notice }: { notice: string | null }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const tab = (m: "in" | "up", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => {
        setMode(m);
        setError(null);
        setConfirm(false);
      }}
      className={cn("flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4 rounded-[14px] border bg-card p-5">
      <div role="tablist" aria-label="Sign in or create an account" className="flex gap-1 rounded-xl bg-muted p-1">
        {tab("in", "Sign in")}
        {tab("up", "Create account")}
      </div>

      {notice && !confirm && (
        <p role="status" className="rounded-lg bg-[#fdf6e7] px-3 py-2 text-sm text-[#92400e]">
          {notice}
        </p>
      )}

      {confirm ? (
        <p role="status" className="rounded-lg bg-[#eef6f6] px-3 py-3 text-sm text-[#0b4b53]">
          Account created. Check your email and open the confirmation link, then sign in.
        </p>
      ) : (
        <form
          key={mode}
          className="space-y-3"
          action={(fd) =>
            start(async () => {
              setError(null);
              if (mode === "in") {
                const res = await signInWithEmail(fd);
                if (res && !res.ok) setError(res.error);
              } else {
                const res = await signUpAccount(fd);
                if (res && !res.ok) setError(res.error);
                else if (res?.ok) setConfirm(true);
              }
            })
          }
        >
          {mode === "up" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="displayName">Your name</Label>
                <Input id="displayName" name="displayName" autoComplete="name" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="roleTitle">Job title (optional)</Label>
                <Input id="roleTitle" name="roleTitle" placeholder="Sales Manager" />
              </div>
            </>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="auth-email">Email</Label>
            <Input id="auth-email" name="email" type="email" autoComplete="email" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auth-password">Password</Label>
            <Input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === "in" ? "current-password" : "new-password"}
              minLength={mode === "up" ? 8 : undefined}
              required
            />
            {mode === "up" && <p className="text-xs text-muted-foreground">At least 8 characters. New accounts are business users; a data owner can change that.</p>}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
          </Button>
        </form>
      )}
    </div>
  );
}
