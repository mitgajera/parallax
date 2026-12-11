"use client";

import { Menu } from "@base-ui/react/menu";
import { BellRing, BriefcaseBusiness, CalendarClock, Crosshair, Ellipsis, LayoutGrid, Medal, Radar } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/markets", label: "Markets", short: "Markets", icon: LayoutGrid },
  { href: "/opportunities", label: "Opportunities", short: "Opportunities", icon: Crosshair },
  { href: "/weekend", label: "Weekend Signal", short: "Weekend", icon: CalendarClock },
  { href: "/radar", label: "Liquidation Radar", short: "Radar", icon: Radar },
  { href: "/issuers", label: "Issuer Tracking Score", short: "Issuers", icon: Medal },
  { href: "/holdings", label: "Holdings", short: "Holdings", icon: BriefcaseBusiness },
  { href: "/alerts", label: "Alerts", short: "Alerts", icon: BellRing },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/markets") return pathname === "/markets" || pathname.startsWith("/asset/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

const ITEM =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-sm whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function NavLinks() {
  return <NavPills pathname={usePathname()} />;
}

export function NavPills({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Primary" className="hidden min-w-0 items-center rounded-full bg-muted p-1 md:flex">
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

const TAB_LINKS = LINKS.slice(0, 4);
const MORE_LINKS = LINKS.slice(4);
const TAB =
  "relative flex h-14 flex-1 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95";
const MORE_ITEM =
  "flex h-11 cursor-default items-center gap-3 rounded-xl px-3 text-sm outline-none select-none data-[highlighted]:bg-muted data-[highlighted]:text-foreground";

export function MobileTabBar() {
  const pathname = usePathname();
  const moreActive = MORE_LINKS.some(({ href }) => isActive(pathname, href));
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-md supports-[backdrop-filter]:bg-background/75 md:hidden"
    >
      <div className="mx-auto flex max-w-md items-center gap-1">
        {TAB_LINKS.map(({ href, short, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn(TAB, active ? "text-foreground" : "text-muted-foreground")}>
              <span
                aria-hidden
                className={cn(
                  "absolute top-1 h-1 w-6 rounded-full bg-foreground transition-[opacity,transform] duration-200 ease-out",
                  active ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0",
                )}
              />
              <Icon aria-hidden className={cn("size-5 transition-transform duration-200", active && "-translate-y-0.5")} />
              {short}
            </Link>
          );
        })}
        <Menu.Root>
          <Menu.Trigger className={cn(TAB, moreActive ? "text-foreground" : "text-muted-foreground")}>
            <span
              aria-hidden
              className={cn(
                "absolute top-1 h-1 w-6 rounded-full bg-foreground transition-[opacity,transform] duration-200",
                moreActive ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0",
              )}
            />
            <Ellipsis aria-hidden className="size-5" />
            More
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner side="top" align="end" sideOffset={10} className="z-50">
              <Menu.Popup className="min-w-56 origin-[var(--transform-origin)] rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-[0_16px_40px_rgb(0_0_0/0.14),0_0_0_1px_rgb(0_0_0/0.06)] transition-[transform,opacity] duration-150 outline-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
                {MORE_LINKS.map(({ href, label, icon: Icon }) => (
                  <Menu.LinkItem key={href} render={<Link href={href} />} className={cn(MORE_ITEM, isActive(pathname, href) && "font-medium")}>
                    <Icon aria-hidden className="size-4 text-muted-foreground" />
                    {label}
                  </Menu.LinkItem>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </nav>
  );
}
