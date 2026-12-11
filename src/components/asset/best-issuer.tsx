"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { compactUsd, etTime, GapPill, usd } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { requestCompare, type CompareData } from "@/components/trade/api";
import { tradeLink } from "@/components/trade/compare-hint";
import { parseSizeInput } from "@/components/trade/ticket-model";
import type { DriftReason } from "@/lib/domain/types";
import type { AssetTokenView } from "@/lib/queries/asset";
import { LADDER_SIZES_USD, type TradeSide } from "@/lib/trade/types";
import { Glyph } from "./glyphs";
import "./best-issuer.css";

const DEBOUNCE_MS = 450;

const DRIFT_LABEL: Record<DriftReason, string> = {
  market_closed: "market closed",
  pre_market: "pre-market",
  post_market: "after hours",
  stale_reference: "reference is stale",
  stale_token: "token data is stale",
  implausible_gap: "gap is implausible",
  foreign_session: "home market closed",
};

type State =
  | { status: "idle" | "loading"; data: CompareData | null }
  | { status: "ok"; data: CompareData }
  | { status: "error"; data: CompareData | null; message: string };

interface BestIssuerProps {
  rwaId: string;
  tokens?: AssetTokenView[];
}

export function BestIssuer({ rwaId, tokens }: BestIssuerProps) {
  const [side, setSide] = useState<TradeSide>("buy");
  const [sizeInput, setSizeInput] = useState("1000");
  const [state, setState] = useState<State>({ status: "idle", data: null });
  const [nonce, setNonce] = useState(0);
  const sizeId = useId();
  const headId = useId();

  const parsed = parseSizeInput(sizeInput);
  const sizeUsd = parsed.ok ? parsed.value : null;

  useEffect(() => {
    if (sizeUsd === null) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setState((prev) => ({ status: "loading", data: prev.data }));
      try {
        const result = await requestCompare({ rwaId, side, sizeUsd }, controller.signal);
        if (!result.ok) setState((prev) => ({ status: "error", data: prev.data, message: result.message }));
        else if (result.data.side !== side || result.data.sizeUsd !== sizeUsd) setState((prev) => ({ status: "error", data: prev.data, message: "The comparison did not match your request." }));
        else setState({ status: "ok", data: result.data });
      } catch {}
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [rwaId, side, sizeUsd, nonce]);

  const data = state.data && state.data.side === side && state.data.sizeUsd === sizeUsd ? state.data : null;
  const loading = state.status === "loading";
  const skeletonRows = Math.max(1, Math.min(tokens?.length ?? 3, 6));
  const bestRow = data?.rows[0]?.status === "ok" ? data.rows[0] : null;

  return (
    <section className="panel bi" aria-labelledby={headId} aria-busy={loading}>
      <div className="bi-h">
        <div>
          <h2 id={headId}>
            Best way to {side}
            {sizeUsd !== null && <span className="mono"> {compactUsd(sizeUsd)}</span>}
          </h2>
          <p>Every verified issuer, quoted on Jupiter at your size</p>
        </div>
        <div className="bi-c">
          <div className="bi-side" role="group" aria-label="Side">
            {(["buy", "sell"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={side === option} onClick={() => setSide(option)}>
                {option === "buy" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
          <label className={`bi-amt${parsed.ok ? "" : " bad"}`} htmlFor={sizeId}>
            <span aria-hidden="true">$</span>
            <input
              id={sizeId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={sizeInput}
              onChange={(event) => setSizeInput(event.target.value)}
              aria-label="Size in USD"
              aria-invalid={!parsed.ok}
            />
          </label>
        </div>
      </div>
      <div className="bi-chips" role="group" aria-label="Quick sizes">
        {LADDER_SIZES_USD.map((preset) => (
          <button key={preset} type="button" aria-pressed={sizeUsd === preset} onClick={() => setSizeInput(String(preset))}>
            {compactUsd(preset)}
          </button>
        ))}
        {!parsed.ok && (
          <span className="bi-err" role="alert">
            {parsed.error}
          </span>
        )}
      </div>

      <div className="bi-ref">
        {data ? (
          <>
            <span>
              Real share{" "}
              {data.referencePrice === null ? <span className="na">–</span> : <b className="mono"><Roll value={usd(data.referencePrice)} /></b>}
            </span>
            <span className={data.tradable ? "bi-live" : "bi-drift"}>
              {data.referencePrice === null ? "No reference, gap unavailable" : data.tradable ? "Live gap" : `Drift, not tradable: ${data.driftReason ? DRIFT_LABEL[data.driftReason] : "market not live"}`}
            </span>
            <span className="bi-at">
              Quoted <Roll value={`${etTime(data.observedAt)} ET`} />
            </span>
          </>
        ) : (
          <span className="bi-at">{sizeUsd === null ? "Enter a valid size" : "Quoting every issuer on Jupiter"}</span>
        )}
      </div>

      <div className="bi-r bi-th" aria-hidden>
        <span>Issuer</span>
        <span className="r">Per share</span>
        <span className="r">Gap vs real</span>
        <span className="r">Vs best</span>
        <span className="r c-liq">Liquidity</span>
        <span />
      </div>

      {data ? (
        <ol className={`bi-rows${loading ? " dim" : ""}`} aria-label={`Issuers ranked for a ${usd(data.sizeUsd)} ${data.side}`}>
          {data.rows.map((row, index) => (
            <li key={row.mint} className={`bi-r${row.status === "ok" && row.best ? " best" : ""}`}>
              <span className="bi-i">
                <span className="bi-n mono" aria-hidden>
                  {row.status === "ok" ? index + 1 : "–"}
                </span>
                <IssuerLogo name={row.issuerName} size={26} />
                <span className="bi-t">
                  <b>{row.issuerName}</b>
                  <small className="mono">{row.symbol}</small>
                </span>
              </span>
              {row.status === "ok" ? (
                <>
                  <span className="r mono tokc bi-p">
                    <Roll value={usd(row.pricePerShareUsd)} />
                  </span>
                  <span className="r bi-g">
                    <GapPill gap={row.gapPct} tradable={data.tradable} />
                  </span>
                  <span className="r mono bi-b">{row.best ? <span className="bi-tag">Best</span> : <Roll value={`+${Math.round(row.costVsBestBps)} bps`} />}</span>
                </>
              ) : (
                <span className="bi-x">{row.reason}</span>
              )}
              <span className="r mono dim c-liq bi-l">{row.liquidityUsd === null ? <span className="na">–</span> : <Roll value={compactUsd(row.liquidityUsd)} />}</span>
              <span className="r bi-a">
                <Link
                  className={`bi-go${row.status === "ok" && row.best ? " pri" : ""}`}
                  href={tradeLink(row.mint, data.side, data.sizeUsd)}
                  aria-label={`Trade ${row.symbol} from ${row.issuerName}, ${data.side} ${usd(data.sizeUsd)}`}
                >
                  Trade
                  <Glyph name="arrow" />
                </Link>
              </span>
            </li>
          ))}
        </ol>
      ) : state.status === "error" ? (
        <div className="bi-e" role="alert">
          <Glyph name="warn" />
          <span>{state.message}</span>
          <button type="button" onClick={() => setNonce((n) => n + 1)} disabled={sizeUsd === null}>
            <Glyph name="retry" />
            Try again
          </button>
        </div>
      ) : (
        <ul className="bi-rows" aria-hidden>
          {Array.from({ length: skeletonRows }, (_, index) => (
            <li key={index} className="bi-r bi-sk">
              <span className="sk w3" />
              <span className="sk" />
              <span className="sk" />
              <span className="sk w2" />
              <span className="sk w2 c-liq" />
              <span />
            </li>
          ))}
        </ul>
      )}

      {data && state.status === "error" && (
        <p className="bi-e" role="alert">
          <Glyph name="warn" />
          <span>{state.message}</span>
        </p>
      )}
      {data && data.rows.length === 0 && <p className="bi-e">No verified Solana tokens are registered for this asset.</p>}
      <p className="sr" role="status" aria-live="polite">
        {loading ? "Comparing issuers" : bestRow ? `Best: ${bestRow.issuerName} at ${usd(bestRow.pricePerShareUsd)} per share` : ""}
      </p>
    </section>
  );
}
