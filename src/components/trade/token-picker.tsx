"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { compactUsd } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { GapRollPill } from "@/components/asset/asset-actions";
import { briefVerdict } from "@/components/asset/asset-logic";
import { Glyph } from "@/components/asset/glyphs";
import type { TradeToken } from "./trade-data";

interface TokenPickerProps {
  tokens: TradeToken[];
  current: TradeToken;
  assetName: string;
  preIpo: boolean;
  onPick: (token: TradeToken) => void;
}

function Pill({ token, preIpo }: { token: TradeToken; preIpo: boolean }) {
  const latest = token.latest;
  if (!latest) return <span className="nref">–</span>;
  if (latest.gapPct === null) return <span className="nref">{preIpo ? "Pre-IPO" : "No reference"}</span>;
  return <GapRollPill gap={latest.gapPct} tradable={briefVerdict(latest).tradable} />;
}

function Liquidity({ token }: { token: TradeToken }) {
  if (token.latest?.liquidityUsd == null) return null;
  return (
    <>
      {" · "}
      <Roll value={compactUsd(token.latest.liquidityUsd)} />
    </>
  );
}

export function TokenPicker({ tokens, current, assetName, preIpo, onPick }: TokenPickerProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function close(focus: boolean) {
    setOpen(false);
    if (focus) button.current?.focus();
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const options = [...(root.current?.querySelectorAll<HTMLButtonElement>(".pick-m button:not(:disabled)") ?? [])];
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      options[(index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      options[event.key === "Home" ? 0 : options.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") setOpen(false);
  }

  return (
    <div className={`pick${open ? " openm" : ""}`} ref={root}>
      <button
        ref={button}
        type="button"
        className="pick-b"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby="pickLbl pickCur"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open) {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === "Escape" && open) close(true);
        }}
      >
        <IssuerLogo name={current.issuerName} size={32} />
        <span className="pi" id="pickCur">
          <b>{current.issuerName}</b>
          <em>
            {current.symbol}
            <Liquidity token={current} />
          </em>
        </span>
        <Pill token={current} preIpo={preIpo} />
        <Glyph name="chev" />
      </button>
      <div className="pick-m" role="listbox" aria-label={`${assetName} tokens`} onKeyDown={onMenuKey} inert={!open}>
        {tokens.map((token) => {
          const selected = token.mint === current.mint;
          return (
            <button
              key={token.mint}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={!token.latest}
              onClick={() => {
                close(true);
                if (!selected) onPick(token);
              }}
            >
              <IssuerLogo name={token.issuerName} size={26} />
              <span className="pi">
                <b>{token.issuerName}</b>
                <em>
                  {token.symbol}
                  {token.latest ? <Liquidity token={token} /> : <span className="say"> · No snapshot</span>}
                </em>
              </span>
              <Pill token={token} preIpo={preIpo} />
              {selected ? <Glyph name="check" className="ck" /> : <span />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
