"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { Logo } from "@/components/app/logo";
import { toast } from "@/components/app/toast";
import type { Company } from "./markets-model";

interface RowMenuProps {
  company: Company | null;
  x: number;
  y: number;
  starred: boolean;
  expanded: boolean;
  onClose: () => void;
  onQuick: () => void;
  onExpand: () => void;
  onStar: () => void;
}

function copy(text: string, done: string) {
  navigator.clipboard?.writeText(text).then(
    () => toast(done),
    () => toast("Could not copy"),
  );
}

export function RowMenu({ company, x, y, starred, expanded, onClose, onQuick, onExpand, onStar }: RowMenuProps) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const open = company !== null;

  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const el = box.current;
    const returnTo = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => el?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }));
    const onDown = (event: PointerEvent) => {
      if (!el?.contains(event.target as Node)) close.current();
    };
    const onScroll = () => close.current();
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      const lost = document.activeElement === document.body || el?.contains(document.activeElement);
      if (returnTo && lost && document.contains(returnTo)) returnTo.focus({ preventScroll: true });
    };
  }, [open]);

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") items[(index + 1) % items.length]?.focus();
    else if (event.key === "ArrowUp") items[(index - 1 + items.length) % items.length]?.focus();
    else if (event.key === "Home") items[0]?.focus();
    else if (event.key === "End") items[items.length - 1]?.focus();
    else if (event.key === "Escape" || event.key === "Tab") onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const act = (run: () => void) => () => {
    onClose();
    run();
  };

  return (
    <div ref={box} className={`ctx${open ? " on" : ""}`} role="menu" aria-label={company ? `${company.name} actions` : "Row actions"} style={{ left: x, top: y }} inert={!open} onKeyDown={onKey}>
      {company && (
        <>
          <div className="ctx-h" aria-hidden>
            <Logo ticker={company.ticker} image={company.image} size={18} />
            <b>{company.name}</b>
          </div>
          <Item label="Quick view" keys="O" onClick={act(onQuick)} />
          <Item label={expanded ? "Hide tokens" : "Show tokens"} keys="X" onClick={act(onExpand)} />
          <Item label={starred ? "Remove from watchlist" : "Add to watchlist"} keys="S" onClick={act(onStar)} />
          <i role="separator" />
          <Item label="Trade best token" onClick={act(() => router.push(`/trade/${encodeURIComponent(company.group.best.mint)}`))} />
          <Item label="Open asset page" onClick={act(() => router.push(`/asset/${encodeURIComponent(company.rwaId)}`))} />
          <i role="separator" />
          <Item label="Copy ticker" onClick={act(() => copy(company.ticker, `Copied ${company.ticker}`))} />
          <Item
            label="Copy link"
            onClick={act(() => copy(`${window.location.origin}/markets#co=${encodeURIComponent(company.rwaId)}`, `Link to ${company.name} copied`))}
          />
        </>
      )}
    </div>
  );
}

function Item({ label, keys, onClick }: { label: string; keys?: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} onClick={onClick}>
      <span>{label}</span>
      {keys && <kbd>{keys}</kbd>}
    </button>
  );
}
