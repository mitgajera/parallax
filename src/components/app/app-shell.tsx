"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, Suspense, useCallback, useEffect } from "react";
import { useWatchlist } from "@/components/watchlist";
import type { PaletteAsset } from "@/lib/palette/search";
import { AssetIndexProvider } from "./asset-index";
import { CommandMenu } from "./command-menu";
import { Icon, type IconName } from "./icons";
import { setSideOpen, syncTheme, useSideOpen } from "./stores";
import { ToastHost } from "./toast";
import { TermsDialog } from "./terms-dialog";
import { WalletConnect } from "./wallet-connect";

interface NavItem {
  key: IconName;
  href: string;
  label: string;
  count?: number;
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/markets") return pathname === "/markets" || pathname.startsWith("/asset/") || pathname.startsWith("/trade/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function toggleCollapsed() {
  const html = document.documentElement;
  const min = html.dataset.ppSide !== "min";
  if (min) html.dataset.ppSide = "min";
  else delete html.dataset.ppSide;
  try {
    window.localStorage.setItem("pp-side", min ? "min" : "full");
  } catch {}
}

function Nav({ main, you, pathname }: { main: NavItem[]; you: NavItem[]; pathname: string | null }) {
  const link = (item: NavItem) => {
    const on = pathname !== null && item.key !== "watchlist" && isActive(pathname, item.href);
    return (
      <Link key={item.key} href={item.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined} title={item.label}>
        <Icon name={item.key} />
        {item.label}
        <em>{item.count ?? ""}</em>
      </Link>
    );
  };
  return (
    <nav className="nav" aria-label="Primary">
      {main.map(link)}
      <span className="sep">You</span>
      {you.map(link)}
    </nav>
  );
}

function LiveNav({ main, you }: { main: NavItem[]; you: NavItem[] }) {
  const pathname = usePathname();
  useEffect(() => setSideOpen(false), [pathname]);
  return <Nav main={main} you={you} pathname={pathname} />;
}

export function AppShell({ index, market, children }: { index: PaletteAsset[]; market: ReactNode; children: ReactNode }) {
  const sideOpen = useSideOpen();
  const { items: watched } = useWatchlist();
  const onToggleSide = useCallback(() => {
    if (window.matchMedia("(max-width: 860px)").matches) setSideOpen(true);
    else toggleCollapsed();
  }, []);

  useEffect(syncTheme, []);

  const main: NavItem[] = [
    { key: "markets", href: "/markets", label: "Markets" },
    { key: "opportunities", href: "/opportunities", label: "Opportunities" },
    { key: "weekend", href: "/weekend", label: "Weekend Signal" },
    { key: "radar", href: "/radar", label: "Radar" },
    { key: "issuers", href: "/issuers", label: "Issuers" },
  ];
  const you: NavItem[] = [
    { key: "watchlist", href: "/markets?view=watchlist", label: "Watchlist", count: watched.size },
    { key: "holdings", href: "/holdings", label: "Holdings" },
    { key: "alerts", href: "/alerts", label: "Alerts" },
    { key: "user", href: "/profile", label: "Profile" },
  ];

  return (
    <div className="app">
      <aside className={`side${sideOpen ? " show" : ""}`} aria-label="Sidebar">
        <Link className="brand" href="/">
          <span className="mark" aria-hidden>
            <i />
            <i />
          </span>
          Parallax
        </Link>
        <CommandMenu index={index} onToggleSide={onToggleSide} />
        <Suspense fallback={<Nav main={main} you={you} pathname={null} />}>
          <LiveNav main={main} you={you} />
        </Suspense>
        <div className="grow" />
        {market}
        <WalletConnect />
      </aside>
      {sideOpen && <div className="side-scrim" aria-hidden onClick={() => setSideOpen(false)} />}
      <main id="main" className="main">
        <AssetIndexProvider index={index}>{children}</AssetIndexProvider>
      </main>
      <TermsDialog />
      <ToastHost />
    </div>
  );
}
