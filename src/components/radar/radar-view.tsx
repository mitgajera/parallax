"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { compactUsd, dur, etTime, pct, usd } from "@/components/app/fmt";
import { Logo } from "@/components/app/logo";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { useNow } from "@/components/app/stores";
import { DataTip, nb, Seg } from "@/components/opportunities/controls";
import type { RadarData } from "@/lib/queries/load-radar";
import type { CurvePoint } from "@/lib/radar/model";

export interface ChipMark {
  ticker: string;
  image: string | null;
}

type Metric = "debtUsd" | "loans" | "stockCollateralUsd";

const n0 = (v: number) => v.toLocaleString("en-US");
const short = (a: string) => (a.length <= 10 ? a : `${a.slice(0, 4)}…${a.slice(-4)}`);
const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");
const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
}

const METRICS: Record<Metric, { label: string; format: (v: number) => string; title: string }> = {
  debtUsd: { label: "Debt", format: compactUsd, title: "Debt that crosses the line" },
  loans: { label: "Loans", format: n0, title: "Loans that cross the line" },
  stockCollateralUsd: { label: "Collateral", format: compactUsd, title: "Stock collateral in those loans" },
};

const EXT = (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M5 11 11 5M6 5h5v5" />
  </svg>
);

function niceMax(v: number) {
  if (v <= 0) return 1;
  const m = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((c) => c * m >= v) ?? 10) * m;
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "down" }) {
  return (
    <div className={`kpi${tone ? ` ${tone}` : ""}`}>
      <small>{label}</small>
      <b>{value === "–" ? <span className="na">–</span> : <Roll value={nb(value)} />}</b>
      <span>{sub}</span>
    </div>
  );
}

function Scenario({ data }: { data: RadarData }) {
  const now = useNow(data.now);
  const { equities, scenario } = data;
  const openLabel = `${NY.format(equities.nextOpenAt)} ET`;
  if (equities.session === "open") {
    return (
      <section className="card scn">
        <div>
          <small>Wall Street is open</small>
          <h2>No opening gap to model right now.</h2>
          <p>Returns at the close.</p>
        </div>
      </section>
    );
  }
  if (!scenario) {
    return (
      <section className="card scn">
        <div>
          <small>Next open {openLabel}</small>
          <h2>No open scenario yet.</h2>
          <p>No fresh token gaps in the last 30 minutes.</p>
        </div>
      </section>
    );
  }
  const hit = scenario.loans > 0;
  const until = equities.nextOpenAt - now;
  return (
    <section className={`card scn${hit ? " hit" : ""}`}>
      <div>
        <small data-tip={openLabel} tabIndex={0}>
          If it opens {until > 0 ? `in ${dur(until)}` : `at ${openLabel}`} at today&apos;s token prices
        </small>
        <h2>
          {hit ? (
            <>
              <span className="mono down">
                <Roll value={compactUsd(scenario.debtUsd)} />
              </span>{" "}
              of debt in{" "}
              <span className="mono">
                <Roll value={n0(scenario.loans)} />
              </span>{" "}
              {scenario.loans === 1 ? "loan crosses" : "loans cross"} the line.
            </>
          ) : (
            "No loan crosses the liquidation line."
          )}
        </h2>
        <p>Tokens without a fresh gap held flat.</p>
      </div>
      {hit && (
        <dl>
          <div>
            <dt>Collateral exposed</dt>
            <dd>
              <Roll value={compactUsd(scenario.stockCollateralUsd)} />
            </dd>
          </div>
          <div>
            <dt>Tokens with a gap</dt>
            <dd>
              <Roll value={String(scenario.assetsWithMove)} />
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}

const PL = 58;
const PR = 14;
const PT = 12;
const PB = 28;

function StressChart({ curve, metric, drop, onDrop }: { curve: CurvePoint[]; metric: Metric; drop: number; onDrop: (d: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  const [readyKey, setReadyKey] = useState("");
  const [drag, setDrag] = useState(false);
  const [ghost, setGhost] = useState<number | null>(null);
  const max = curve.length - 1;
  const H = W < 480 ? 220 : 250;
  const met = METRICS[metric];

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setW(Math.round(Math.min(640, Math.max(300, el.clientWidth || 640))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const drawKey = `${metric}-${W}`;
  const init = readyKey !== drawKey;
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReadyKey(drawKey));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [drawKey]);

  const yMax = niceMax(curve[max][metric]);
  const x = (d: number) => PL + (d / max) * (W - PL - PR);
  const y = (v: number) => H - PB - (v / yMax) * (H - PT - PB);
  const stepPath = (to: number) => {
    let d = `M${x(0)},${y(curve[0][metric])}`;
    for (let i = 1; i <= to; i++) d += `H${x(i).toFixed(1)}V${y(curve[i][metric]).toFixed(1)}`;
    return d;
  };
  const point = curve[drop];

  useLayoutEffect(() => {
    const el = tip.current;
    const box = svg.current?.getBoundingClientRect();
    if (!el || !box) return;
    const px = (x(drop) / W) * box.width;
    el.style.transform = `translateX(${Math.max(0, Math.min(box.width - (el.offsetWidth || 150), px + 10))}px)`;
  });

  const pick = (clientX: number) => {
    const box = svg.current!.getBoundingClientRect();
    const lx = ((clientX - box.left) / box.width) * W;
    return Math.max(0, Math.min(max, Math.round(((lx - PL) / (W - PL - PR)) * max)));
  };

  return (
    <div ref={wrap} className={`chw${init ? " init" : ""}${drag ? " drag" : ""}`}>
      <svg
        ref={svg}
        className={`ch${init ? " init" : ""}${drag ? " drag" : ""}${ghost !== null ? " hov" : ""}`}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`At a ${drop}% lower open, ${compactUsd(point.debtUsd)} of debt in ${point.loans} loans crosses the liquidation line`}
        onPointerDown={(event) => {
          setDrag(true);
          event.currentTarget.setPointerCapture(event.pointerId);
          onDrop(pick(event.clientX));
        }}
        onPointerMove={(event) => {
          const d = pick(event.clientX);
          if (drag || event.pointerType === "mouse") onDrop(d);
          setGhost(d);
        }}
        onPointerUp={() => setDrag(false)}
        onPointerCancel={() => setDrag(false)}
        onPointerLeave={() => {
          setDrag(false);
          setGhost(null);
        }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line className="gl" x1={PL} x2={W - PR} y1={y(f * yMax)} y2={y(f * yMax)} />
            <text x={PL - 8} y={y(f * yMax) + 3.5} textAnchor="end">
              {met.format(f * yMax)}
            </text>
          </g>
        ))}
        <line className="base" x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} />
        {[0, 10, 20, 30, 40]
          .filter((d) => d <= max)
          .map((d) => (
            <text key={d} x={x(d)} y={H - 8} textAnchor="middle">
              {d ? `−${d}%` : "0%"}
            </text>
          ))}
        <line className="ghost" x1={0} x2={0} y1={PT} y2={y(0)} style={{ transform: `translateX(${x(ghost ?? 0)}px)` }} />
        <path key={`all-${metric}-${W}`} className="all" d={stepPath(max)} pathLength={1} />
        <path key={`sel-${metric}-${W}`} className="sel" d={stepPath(drop)} pathLength={1} />
        <g className="mkg" style={{ transform: `translateX(${x(drop)}px)` }}>
          <line className="mk" x1={0} x2={0} y1={PT} y2={y(0)} />
        </g>
        <circle className="dot" r={4.5} cx={0} cy={0} style={{ transform: `translate(${x(drop)}px, ${y(point[metric])}px)` }} />
      </svg>
      <div ref={tip} className="cht" aria-hidden>
        <b>▼ −{drop}%</b> · <em>{met.format(point[metric])}</em> {met.label.toLowerCase()}
      </div>
    </div>
  );
}

function Stress({ data }: { data: RadarData }) {
  const curve = data.curve;
  const max = curve.length - 1;
  const [drop, setDrop] = useState(Math.min(10, max));
  const [metric, setMetric] = useState<Metric>("debtUsd");
  const point = curve[drop];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element).closest?.("input, button, a, textarea, select")) return;
      if (event.key === "ArrowRight") setDrop((d) => Math.min(max, d + 1));
      else if (event.key === "ArrowLeft") setDrop((d) => Math.max(0, d - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [max]);

  return (
    <>
      <div className="sec">
        <h2 id="stH">Stress test</h2>
        <p>Same drop for every stock</p>
      </div>
      <section className="card stress" aria-labelledby="stH">
        <div className="ctl">
          <div>
            <label htmlFor="drop">If Wall Street opens</label>
            <div className="drop" aria-hidden>
              <span className="ar">▼</span>
              <span>
                <Roll value={drop ? `−${drop}%` : "0%"} />
              </span>
            </div>
            <div className="rw" style={{ "--p": `calc(${drop / max} * (100% - 18px) + 9px)` } as CSSProperties}>
              <span className="fl" />
              <span className="tk5" aria-hidden>
                {Array.from({ length: Math.floor(max / 5) + 1 }, (_, k) => (
                  <i key={k} style={{ left: `${((k * 5) / max) * 100}%` }} />
                ))}
              </span>
              <input
                className="rng"
                id="drop"
                type="range"
                min={0}
                max={max}
                step={1}
                value={drop}
                onChange={(event) => setDrop(Number(event.target.value))}
                aria-valuetext={`${drop}% lower open: ${compactUsd(point.debtUsd)} of debt in ${point.loans} loans past the line`}
              />
            </div>
            <div className="rticks" aria-hidden>
              <span>0%</span>
              <span>−{max / 2}%</span>
              <span>−{max}%</span>
            </div>
          </div>
          <dl className="out" aria-live="polite">
            <div>
              <dt>Debt past the line</dt>
              <dd className={point.debtUsd > 0 ? "down" : ""}>
                <Roll value={compactUsd(point.debtUsd)} />
              </dd>
              <dd className="s">
                <span className="mono">
                  <Roll value={share(point.debtUsd, data.debtUsd)} />
                </span>{" "}
                of stock-backed debt
              </dd>
            </div>
            <div className="two">
              <div>
                <dt>Loans</dt>
                <dd>
                  <Roll value={n0(point.loans)} />
                </dd>
              </div>
              <div>
                <dt>Stock collateral</dt>
                <dd>
                  <Roll value={compactUsd(point.stockCollateralUsd)} />
                </dd>
              </div>
            </div>
          </dl>
        </div>
        <figure className="plot">
          <figcaption className="plot-h">
            <div>
              <b>{METRICS[metric].title}</b>
              <span>by size of the opening drop</span>
            </div>
            <Seg
              label="Chart metric"
              items={(Object.keys(METRICS) as Metric[]).map((key) => ({ key, label: METRICS[key].label }))}
              value={metric}
              onChange={setMetric}
            />
          </figcaption>
          <StressChart curve={curve} metric={metric} drop={drop} onDrop={setDrop} />
        </figure>
      </section>
    </>
  );
}

function Chip({ name, mark }: { name: string; mark: ChipMark | undefined }) {
  if (!mark) return <span className="tkc nl0">{name}</span>;
  return (
    <span className="tkc">
      <Logo ticker={mark.ticker} image={mark.image} size={16} />
      {name}
    </span>
  );
}

export function RadarView({
  data,
  exposureImages,
  chips,
}: {
  data: RadarData;
  exposureImages: Record<string, string | null>;
  chips: Record<string, ChipMark>;
}) {
  usePageShortcuts([["← →", "Change the drop"]]);
  const now = useNow(data.now);
  const ten = data.curve[10];
  const maxValue = Math.max(0, ...data.exposure.map((e) => e.valueUsd)) || 1;

  return (
    <>
      <section className={`kpis${ten ? " k5" : ""}`} aria-label="Kamino exposure totals">
        <Kpi label="Stock collateral" value={compactUsd(data.stockCollateralUsd)} sub={`${data.exposure.length} tokens posted`} />
        <Kpi label="Debt backed by it" value={compactUsd(data.debtUsd)} sub={`${share(data.debtUsd, data.stockCollateralUsd)} of collateral`} />
        <Kpi label="Loans" value={n0(data.loans)} sub="with stock collateral" />
        <div className="kpi">
          <small>Kamino markets</small>
          <b>
            <Roll value={String(data.markets.length)} />
          </b>
          <span title={`Read from Kamino at ${etTime(data.fetchedAt)} ET`}>
            {data.failedMarkets.length ? `${data.failedMarkets.length} unread · ` : ""}read {ago(now - data.fetchedAt)}
          </span>
        </div>
        {ten && <Kpi label="Past the line at ▼ −10%" value={compactUsd(ten.debtUsd)} sub={`${n0(ten.loans)} loans`} tone="down" />}
      </section>

      <Scenario data={data} />

      {data.curve.length > 1 && <Stress data={data} />}

      <div className="sec">
        <h2 id="xH">Collateral on the line</h2>
        <p>{data.exposure.length} tokens in loans with debt</p>
      </div>
      <div className="table xt" role="region" aria-labelledby="xH">
        <div className="th">
          <span>Token</span>
          <span className="hide-s">Collateral</span>
          <span className="r">Loans</span>
          <span className="r hide-m">Kamino price</span>
          <span className="r">Implied open move</span>
        </div>
        {data.exposure.length ? (
          data.exposure.map((e, i) => {
            const move = e.impliedMovePct;
            const flat = move !== null && Math.abs(move) < 0.005;
            return (
              <div className="xr" key={e.mint} style={{ "--i": i } as CSSProperties}>
                <span className="co">
                  <Link href={`/asset/${encodeURIComponent(e.stock.rwaId)}`} aria-label={`${e.name}, ${e.stock.ticker} by ${e.stock.issuerName}`}>
                    <Logo ticker={e.stock.ticker} image={exposureImages[e.mint]} size={30} />
                    <span className="nm">
                      <b>{e.name}</b>
                      <em>
                        {e.stock.ticker} · {e.stock.issuerName}
                      </em>
                    </span>
                  </Link>
                </span>
                <span className="vb hide-s" style={{ "--i": i } as CSSProperties}>
                  <span className="mono">{compactUsd(e.valueUsd)}</span>
                  <i style={{ "--w": `${((e.valueUsd / maxValue) * 100).toFixed(1)}%` } as CSSProperties} />
                </span>
                <span className="r mono">{n0(e.loans)}</span>
                <span className="r mono hide-m">{e.oraclePriceUsd === null ? <span className="na">–</span> : usd(e.oraclePriceUsd)}</span>
                <span className="r">
                  {move === null ? (
                    <span className="na">–</span>
                  ) : (
                    <span className={`mvp ${flat ? "flat" : move > 0 ? "up" : "down"}`}>
                      {flat ? "" : move > 0 ? "▲ " : "▼ "}
                      {pct(move)}
                    </span>
                  )}
                </span>
              </div>
            );
          })
        ) : (
          <div className="empty">
            <b>No stock collateral in loans with debt.</b>
          </div>
        )}
      </div>

      <div className="sec">
        <h2 id="nH">Closest to the line</h2>
        <p>Loans over $100, smallest drop first</p>
      </div>
      <div className="grid2">
        <section className="table" aria-labelledby="nH" style={{ margin: 0 }}>
          <div className="th nh">
            <span className="hide-s" />
            <span>Loan collateral and account</span>
            <span className="r">Debt</span>
            <span className="r hide-s">Collateral</span>
            <span className="r">Liquidates at</span>
          </div>
          <ol className="nl">
            {data.nearest.length ? (
              data.nearest.map((loan, i) => {
                const rest = loan.collateral.slice(3);
                return (
                  <li key={loan.address} style={{ "--i": i } as CSSProperties}>
                    <span className="rk">{String(i + 1).padStart(2, "0")}</span>
                    <span className="who">
                      <span className="tkl">
                        {loan.collateral.slice(0, 3).map((name) => (
                          <Chip key={name} name={name} mark={chips[name]} />
                        ))}
                        {rest.length > 0 && (
                          <span className="tkc more" tabIndex={0} data-tip={rest.join(", ")} aria-label={`Also ${rest.join(", ")}`}>
                            +{rest.length}
                          </span>
                        )}
                      </span>
                      <span className="meta">
                        <span>{loan.market}</span>
                        <a
                          href={`https://solscan.io/account/${loan.address}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`View loan ${short(loan.address)} on Solscan`}
                        >
                          {short(loan.address)}
                          {EXT}
                        </a>
                      </span>
                    </span>
                    <span className="v">
                      <b>{compactUsd(loan.debtUsd)}</b>
                    </span>
                    <span className="v hide-s">
                      <b>{compactUsd(loan.stockCollateralUsd)}</b>
                    </span>
                    <span className="lbl">{loan.movePct >= 0 ? "At the line" : `▼ ${pct(loan.movePct, 1)}`}</span>
                  </li>
                );
              })
            ) : (
              <li className="dim" style={{ "--i": 0, display: "block" } as CSSProperties}>
                No loan over $100 is near the line.
              </li>
            )}
          </ol>
        </section>
        <section className="card" aria-labelledby="mH">
          <div className="card-h">
            <h2 id="mH">By market</h2>
            <span>{data.markets.length} Kamino markets</span>
          </div>
          <div className="mk-c">
            {data.markets.map((m) => {
              const ratio = m.stockCollateralUsd > 0 ? (m.debtUsd / m.stockCollateralUsd) * 100 : null;
              return (
                <div className="mkr" key={m.name}>
                  <div className="mkr-h">
                    <b>{m.name}</b>
                    <span>{share(m.debtUsd, data.debtUsd)} of debt</span>
                  </div>
                  <dl>
                    <div>
                      <dt>Loans</dt>
                      <dd>{n0(m.loans)}</dd>
                    </div>
                    <div>
                      <dt>Debt</dt>
                      <dd>{compactUsd(m.debtUsd)}</dd>
                    </div>
                    <div>
                      <dt>Collateral</dt>
                      <dd>{compactUsd(m.stockCollateralUsd)}</dd>
                    </div>
                  </dl>
                  {ratio !== null && (
                    <>
                      <div className="ltv" role="img" aria-label={`Debt is ${ratio.toFixed(1)}% of stock collateral`}>
                        <i style={{ "--w": `${Math.min(100, ratio).toFixed(1)}%` } as CSSProperties} />
                      </div>
                      <small>
                        <span className="mono">{ratio.toFixed(1)}%</span> debt to collateral
                      </small>
                    </>
                  )}
                </div>
              );
            })}
            {data.failedMarkets.length > 0 && <p className="fail">Unread: {data.failedMarkets.join(", ")}.</p>}
          </div>
        </section>
      </div>
      <p className="meth">Read from Kamino lending accounts on Solana at {etTime(data.fetchedAt)} ET. Not financial advice.</p>
      <DataTip />
    </>
  );
}
