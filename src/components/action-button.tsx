"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/types";

type Props = {
  run: () => Promise<ActionResult<unknown>>;
  children: React.ReactNode;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  confirmText?: string;
  onSuccess?: (data: unknown) => void;
  className?: string;
};

/** Runs a server action, shows its error inline, and refreshes the page on success. */
export function ActionButton({ run, children, variant, size, confirmText, onSuccess, className }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={pending}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          setError(null);
          start(async () => {
            const res = await run();
            if (!res.ok) setError(res.error);
            else {
              onSuccess?.(res.data);
              router.refresh();
            }
          });
        }}
      >
        {pending ? "Working…" : children}
      </Button>
      {error && (
        <span role="alert" className="max-w-xs text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
