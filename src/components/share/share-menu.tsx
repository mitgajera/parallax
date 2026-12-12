"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/app/icons";
import { toast } from "@/components/app/toast";
import { blinkUrls } from "@/lib/actions/links";

interface ShareMenuProps {
  symbol: string;
  mint: string | null;
  label: string;
}

function copy(text: string, done: string) {
  if (!navigator.clipboard) return toast("Copy is blocked in this browser");
  navigator.clipboard.writeText(text).then(
    () => toast(done),
    () => toast("Copy is blocked in this browser"),
  );
}

export function ShareMenu({ symbol, mint, label }: ShareMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        root.current?.querySelector<HTMLElement>(".shm-t")?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(".shm-p button")?.focus());
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function run(action: () => void) {
    action();
    setOpen(false);
  }

  const urls = () => (mint ? blinkUrls(window.location.origin, mint) : null);

  return (
    <div className="shm" ref={root}>
      <button type="button" className="btn shm-t" aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <Icon name="share" />
        Share
      </button>
      {open && (
        <div className="shm-p" id={id} role="menu" aria-label={`Share ${label}`}>
          <button type="button" role="menuitem" onClick={() => run(() => copy(window.location.href, `Link to ${symbol} copied`))}>
            <Icon name="link" />
            <span>
              <b>Copy link</b>
              <em>This page</em>
            </span>
          </button>
          {mint && (
            <>
              <button type="button" role="menuitem" onClick={() => run(() => { const u = urls(); if (u) copy(u.blink, `Blink for ${symbol} copied`); })}>
                <Icon name="bolt" />
                <span>
                  <b>Copy Blink</b>
                  <em>Buy {symbol} from any Blink-ready app</em>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  run(() => {
                    const u = urls();
                    if (!u) return;
                    const text = `${label} on Solana, priced against the real share on Parallax`;
                    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(u.blink)}`, "_blank", "noopener,noreferrer");
                  })
                }
              >
                <Icon name="xlogo" />
                <span>
                  <b>Post on X</b>
                  <em>Shares a buy Blink</em>
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
