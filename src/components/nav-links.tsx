"use client";

import { BellRing, BriefcaseBusiness, CalendarClock, Radar, Crosshair, LayoutGrid, Medal } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Board", short: "Board", icon: LayoutGrid },
  { href: "/opportunities", label: "Opportunities", short: "Opportunities", icon: Crosshair },
  { href: "/weekend", label: "Weekend Signal", short: "Weekend", icon: CalendarClock },
  { href: "/radar", label: "Liquidation Radar", short: "Radar", icon: Radar },
  { href: "/issuers", label: "Issuer Tracking Score", short: "Issuers", icon: Medal },
  { href: "/holdings", label: "Holdings", short: "Holdings", icon: BriefcaseBusiness },
  { href: "/alerts", label: "Alerts", short: "Alerts", icon: BellRing },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/" || pathname.startsWith("/asset/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

const ITEM =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-sm whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function NavLinks() {
  return <NavPills pathname={usePathname()} />;
}

export function NavPills({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Primary" className="flex min-w-0 items-center rounded-full bg-muted p-1">
      {LINKS.map(({ href, label, short, icon: Icon }) => {
        const active = pathname !== null && isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            aria-label={label}
            className={cn(
              ITEM,
              "w-8 lg:w-auto lg:px-3",
              active ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.04)]" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon aria-hidden className="size-4 lg:hidden" />
            <span className="hidden lg:inline">{short}</span>
          </Link>
        );
      })}
    </nav>
  );
}
