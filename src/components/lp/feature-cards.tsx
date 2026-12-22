import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { formatCompactUsd, formatDuration, formatPct, formatUsd } from "@/lib/format";
import type { LandingData, LandingRadar, LandingWeekend } from "@/lib/queries/load-landing";
import { CompanyLogo } from "./company-logo";
import { FeatureStack } from "./feature-stack";
import { Reveal } from "./reveal";
import { Roll } from "./roll";
import { etClock } from "./week-time";
import "./sections.css";

const arrow = (value: number) => (value >= 0 ? "▲" : "▼");
const dir = (value: number) => (value >= 0 ? "up" : "down");
const STEPS = [
  ["Weekend", "Tokens keep trading"],
  ["Before the bell", "Forecast hashed on Solana"],
  ["9:30 ET", "Market opens"],
  ["After the open", "Scored in public"],
] as const;

function Fact({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <b>{value}</b>
      <small>{label}</small>
    </div>
  );
}

function More({ href, children }: { href: string; children: string }) {
  return (
    <Link className="more" href={href}>
      {children} <span className="arr">→</span>
    </Link>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="sheet fempty">
      <b>{title}</b>
      <small>{body}</small>
    </div>
  );
}

function Tick() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

function MarketsCard({ data }: { data: LandingData }) {
  const rows = data.widest;
  const range = Math.max(1, Math.ceil(Math.max(0, ...rows.map((row) => Math.abs(row.gapPct)))));
  return (
    <Reveal as="article" className="fcard">
      <div className="copy">
        <span className="lab">
          <i>01</i>Markets
        </span>
        <h3>Every gap, priced against the real share.</h3>
        <p>Every issuer&apos;s token, grouped by company and measured against the live share price. Green above the share, red below.</p>
        <div className="facts">
          <Fact value={<Roll value={data.companies.toLocaleString("en-US")} />} label="companies" />
          <Fact value={<Roll value={data.tokens.toLocaleString("en-US")} />} label="tokens" />
          <Fact value={<Roll value={String(data.issuers.length)} />} label="issuers" />
          <Fact value={<Roll value={String(data.priced)} />} label="priced this week" />
        </div>
        <More href="/markets">Open Markets</More>
      </div>
      <div className="panel">
        <div className="ph">
          <b>Widest gaps</b> · token vs real share
          <span className="live">{data.recordedAt === null ? "awaiting first price" : etClock(data.recordedAt).label}</span>
        </div>
        {rows.length === 0 ? (
          <Empty title="No priced gaps yet" body="Gaps appear once a token and its real share both have a fresh price." />
        ) : (
          <>
            <div className="sheet">
              <div className="gh">
                <span>Company</span>
                <span>Real</span>
                <span>Token</span>
                <span>Gap</span>
                <span />
              </div>
              {rows.map((row, k) => (
                <div key={row.mint} className="gm" style={{ "--k": k } as CSSProperties}>
                  <span className="co">
                    <CompanyLogo ticker={row.ticker} image={row.image} />
                    <span>
                      <b>{row.name}</b>
                      <small>{row.ticker}</small>
                    </span>
                  </span>
                  <span className="px">{formatUsd(row.realPrice)}</span>
                  <span className="px t">{formatUsd(row.tokenPrice)}</span>
                  <span className="meter">
                    <span className={`f ${dir(row.gapPct)}`} style={{ "--w": `${(Math.abs(row.gapPct) / range) * 50}%` } as CSSProperties} />
                    <span className="z" />
                  </span>
                  <span className={`pc ${dir(row.gapPct)}`}>
                    {arrow(row.gapPct)} {formatPct(row.gapPct)}
                  </span>
                </div>
              ))}
            </div>
            <div className="scalebar">
              <span>
                <em>−{range}%</em>
                <em>real</em>
                <em>+{range}%</em>
              </span>
            </div>
          </>
        )}
      </div>
    </Reveal>
  );
}

function shortHash(hash: string): string {
  return hash.length <= 12 ? hash : `${hash.slice(0, 8)}…${hash.slice(-4)}`;
}

function WeekendCard({ weekend, now }: { weekend: LandingWeekend | null; now: number }) {
  const hit = weekend?.directionHitPct ?? null;
  const base = weekend?.alwaysUpHitPct ?? null;
  const lockIn = weekend?.nextLockAt != null && weekend.nextLockAt > now ? formatDuration(weekend.nextLockAt - now) : null;
  const receipt = weekend?.receipt ?? null;
  const hitPct = hit === null ? null : Math.round(hit);
  const basePct = base === null ? null : Math.round(base);
  const delta = hitPct !== null && basePct !== null ? hitPct - basePct : null;
  return (
    <Reveal as="article" className="fcard">
      <div className="copy">
        <span className="lab">
          <i>02</i>Weekend Signal
        </span>
        <h3>Monday&apos;s open, called on Saturday.</h3>
        <p>
          Weekend token moves imply where each stock opens. The forecast is hashed and committed on Solana before the bell, so nobody can edit it
          after.
        </p>
        {hitPct !== null || lockIn ? (
          <div className="facts">
            {hitPct !== null && weekend ? <Fact value={<Roll value={String(weekend.scored)} />} label="assets scored" /> : null}
            {hitPct !== null ? <Fact value={<Roll value={`${hitPct}%`} />} label="direction right" /> : null}
            {lockIn ? <Fact value={lockIn} label="to next lock" /> : null}
          </div>
        ) : null}
        <More href="/weekend">See the receipts</More>
      </div>
      <div className="panel">
        <div className="ph">
          <b>How a forecast is made</b>
        </div>
        <div className="sheet flow">
          {STEPS.map(([when, what], k) => (
            <div key={when} className="fs" style={{ "--k": k } as CSSProperties}>
              <i>
                <Tick />
              </i>
              <small>{when}</small>
              <b>{what}</b>
            </div>
          ))}
        </div>
        {hitPct === null ? (
          <Empty
            title="First weekend scores after Monday's open"
            body="Each forecast is scored against the real opening price. Until one has been scored, there is no hit rate to show."
          />
        ) : (
          <div className="sheet score">
            <div className="big">
              <b>
                <Roll value={`${hitPct}%`} />
              </b>
              <small>direction right</small>
            </div>
            <div>
              {delta !== null ? (
                <span className={delta >= 0 ? "delta" : "delta down"}>
                  {arrow(delta)} {delta >= 0 ? "+" : "−"}
                  {Math.abs(delta)} pts vs always guessing up
                </span>
              ) : null}
            </div>
            <div>
              <div className="hbar">
                <span>Parallax</span>
                <b>{hitPct}%</b>
                <span className="tr">
                  <i style={{ "--w": `${hitPct}%` } as CSSProperties} />
                </span>
              </div>
              {basePct !== null ? (
                <div className="hbar base">
                  <span>Always guessing up</span>
                  <b>{basePct}%</b>
                  <span className="tr">
                    <i style={{ "--w": `${basePct}%`, "--dl": "550ms" } as CSSProperties} />
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        )}
        <div className="lock">
          <svg viewBox="0 0 24 24" aria-hidden>
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 018 0v3" />
          </svg>
          {receipt ? (
            <span>
              {receipt.signature ? (
                <a href={`https://solscan.io/tx/${receipt.signature}`} target="_blank" rel="noopener noreferrer">
                  sha256 {shortHash(receipt.sha256)} on Solana
                </a>
              ) : (
                `sha256 ${shortHash(receipt.sha256)} on Solana`
              )}
            </span>
          ) : (
            <span>sha256 committed on Solana</span>
          )}
          <span>{lockIn ? `locks in ${lockIn}` : receipt ? `weekend of ${receipt.closeDate}` : "next lock not scheduled"}</span>
        </div>
      </div>
    </Reveal>
  );
}

function RadarCard({ radar }: { radar: LandingRadar | null }) {
  const stress = radar?.stress ?? null;
  const cells = radar && stress ? Math.min(100, stress.loans > 0 ? Math.max(1, Math.round((stress.loans / radar.loans) * 100)) : 0) : 0;
  const riskShare = radar && stress && radar.debtUsd > 0 ? (stress.debtUsd / radar.debtUsd) * 100 : 0;
  return (
    <Reveal as="article" className="fcard">
      <div className="copy">
        <span className="lab">
          <i>03</i>Liquidation Radar
        </span>
        <h3>If stocks open lower, these loans break.</h3>
        <p>Every Kamino loan backed by tokenized stocks, read live from Solana and stress tested against a gap at the open.</p>
        {radar ? (
          <div className="facts">
            <Fact value={<Roll value={radar.loans.toLocaleString("en-US")} />} label="loans" />
            <Fact value={<Roll value={formatCompactUsd(radar.debtUsd)} />} label="borrowed" />
            <Fact value={<Roll value={formatCompactUsd(radar.collateralUsd)} />} label="collateral" />
          </div>
        ) : null}
        <More href="/radar">Open Radar</More>
      </div>
      <div className="panel">
        <div className="ph">
          <b>Stress test</b>
          <span className="live">{radar ? "Kamino · live" : "Kamino · unavailable"}</span>
        </div>
        {radar && stress ? (
          <>
            <div className="shock">
              <span className="chip">−{radar.stressDropPct}%</span>every tokenized stock opens {radar.stressDropPct}% lower
            </div>
            <div className="sheet loss">
              <div className="big">
                <Roll value={formatCompactUsd(stress.debtUsd)} />
                <small>
                  of debt liquidated across {stress.loans.toLocaleString("en-US")} {stress.loans === 1 ? "loan" : "loans"}
                </small>
              </div>
              <div>
                <div className="waffle" aria-hidden>
                  {Array.from({ length: 100 }, (_, k) => (
                    <i key={k} className={k >= 100 - cells ? "hit" : undefined} style={{ "--k": k } as CSSProperties} />
                  ))}
                </div>
                <div className="wcap">
                  {stress.loans.toLocaleString("en-US")} of {radar.loans.toLocaleString("en-US")} loans
                </div>
              </div>
            </div>
            <div className="sheet stackbar">
              <span className="tr">
                <i className="debt" style={{ "--w": "100%" } as CSSProperties} />
                <i className="risk" style={{ "--w": `${riskShare > 0 ? Math.max(riskShare, 1.2).toFixed(2) : 0}%` } as CSSProperties} />
              </span>
              <div className="lg2">
                <span>
                  <em style={{ background: "var(--ink)" }} />
                  {formatCompactUsd(radar.debtUsd)} borrowed
                </span>
                <span>
                  <em style={{ background: "var(--down-l)" }} />
                  {riskShare.toFixed(1)}% of it liquidated
                </span>
              </div>
            </div>
          </>
        ) : (
          <Empty
            title={radar ? "Stress figures unavailable" : "Radar data is unavailable right now"}
            body={
              radar
                ? "The loan book loaded, but the stress curve did not. Open Radar for the full picture."
                : "Kamino loans could not be read from Solana just now. Nothing is shown rather than a stale number."
            }
          />
        )}
      </div>
    </Reveal>
  );
}

export function FeatureCards({ data }: { data: LandingData }) {
  return (
    <div className="wrap">
      <section className="stack" id="how">
        <Reveal
          as="svg"
          className="scrib faint doodle reveal seen-anim"
          viewBox="0 0 220 120"
          style={{ right: 40, top: 120, width: 220, height: 120 }}
          aria-hidden
        >
          <path pathLength={1} d="M10 90 C 40 20, 80 110, 110 50 S 170 10, 210 60" />
          <path pathLength={1} style={{ animationDelay: "400ms" }} d="M150 100 c 10 -12, 26 -12, 30 0 s -14 18, -26 6" />
        </Reveal>
        <Reveal className="sec-h reveal">
          <svg
            className="scrib"
            viewBox="0 0 40 40"
            style={{ left: -30, top: -8, width: 22, height: 22, "--dl": "300ms", "--dur": "600ms" } as CSSProperties}
            aria-hidden
          >
            <path pathLength={1} d="M20 4 L23 16 L36 20 L23 24 L20 36 L17 24 L4 20 L17 16 Z" />
          </svg>
          <span className="kicker">What you get</span>
          <svg className="scrib dd-sec" viewBox="0 0 120 90" style={{ "--dl": "700ms", "--dur": "1100ms" } as CSSProperties} aria-hidden>
            <path pathLength={1} d="M8 10 C 60 0, 110 20, 96 56 C 90 72, 70 80, 58 84 M58 84 L 72 86 M58 84 L 64 72" />
          </svg>
          <span className="hand dd-sec-t" style={{ "--dl": "1500ms" } as CSSProperties} aria-hidden>
            all of it live, scroll on
          </span>
          <h2>One terminal for every tokenized stock.</h2>
          <p>Real numbers from live sources. Nothing invented, nothing interpolated.</p>
        </Reveal>
        <FeatureStack>
          <MarketsCard data={data} />
          <WeekendCard weekend={data.weekend} now={data.now} />
          <RadarCard radar={data.radar} />
        </FeatureStack>
      </section>
    </div>
  );
}
