"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Clock, Database, Inbox, LayoutGrid, MessageSquarePlus, Network, Repeat, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/catalog", label: "Catalog", icon: Database },
  { href: "/explorer", label: "Explorer", icon: Network },
  { href: "/proposals", label: "Changes", icon: Repeat },
  { href: "/inbox", label: "Approval inbox", icon: Inbox, badgeKey: "inbox" },
  { href: "/requests", label: "Requests", icon: MessageSquarePlus },
  { href: "/audit", label: "Audit history", icon: Clock },
  { href: "/notifications", label: "Notifications", icon: Bell, badgeKey: "unread" },
  { href: "/people", label: "People", icon: Users, ownerOnly: true },
] as const;

export function Nav({ counts, isOwner }: { counts: { inbox: number; unread: number }; isOwner: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-0.5 overflow-x-auto md:flex-col">
      {ITEMS.filter((i) => !("ownerOnly" in i) || isOwner).map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        const count = "badgeKey" in item ? counts[item.badgeKey] : 0;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors",
              active ? "bg-sidebar-accent text-white" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-white",
            )}
          >
            <Icon className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
            {item.label}
            {count > 0 && (
              <span className="ml-auto rounded-full bg-sidebar-primary px-2 text-xs font-semibold leading-5 text-sidebar-primary-foreground">
                {count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
