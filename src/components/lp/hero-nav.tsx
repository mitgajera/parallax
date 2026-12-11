"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { CommandPalette } from "@/components/command-palette";
import type { PaletteAsset } from "@/lib/palette/search";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/markets", label: "Markets" },
  { href: "/opportunities", label: "Opportunities" },
  { href: "/weekend", label: "Weekend Signal" },
  { href: "/radar", label: "Radar" },
  { href: "/issuers", label: "Issuers" },
];

function subscribe(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

const isScrolled = () => window.scrollY > 16;
const serverScrolled = () => false;

// The palette listens for Ctrl/Cmd K on window; its own trigger does not fit this nav, so it stays hidden.
function openPalette() {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
}

export function HeroNav({ index }: { index: PaletteAsset[] }) {
  const scrolled = useSyncExternalStore(subscribe, isScrolled, serverScrolled);
  return (
    <header className={cn("nav", scrolled && "scrolled")}>
      <div className="wrap">
        <Link className="brand" href="/">
          <span className="mark" aria-hidden>
            <i />
            <i />
          </span>
          Parallax
        </Link>
        <nav className="links" aria-label="Main">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="navr">
          <button type="button" className="kbd" aria-label="Search" onClick={openPalette}>
            Search <b>⌘K</b>
          </button>
          <Link className="btn ink sm" href="/markets">
            Open app
          </Link>
        </div>
        <div hidden>
          <CommandPalette index={index} />
        </div>
      </div>
    </header>
  );
}
