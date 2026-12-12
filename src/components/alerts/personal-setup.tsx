"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { z } from "zod";
import { Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { useWatchlist } from "@/components/watchlist";
import { MAX_FOLLOWS, MAX_THRESHOLD_BPS, MIN_THRESHOLD_BPS } from "@/lib/alerts/model";
import { type AlertCompany, logoSrc, Picker, Quick } from "./parts";
import { type FollowDirection, quietLabel } from "./preview";
import { type MarketInfo, RuleSummary, type RuleStatus } from "./summary";

const MANAGE_KEY = "parallax:alerts-manage";
const MANAGE_EVENT = "parallax:alerts-manage";
const BPS_CHIPS = [25, 50, 100, 200];
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const setupSchema = z.object({ link: z.url().startsWith("https://t.me/"), expiresAt: z.number(), manageToken: z.string().regex(TOKEN) });
const statusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("pending") }),
  z.object({
    status: z.literal("linked"),
    followed: z.array(z.string()),
    held: z.array(z.string()),
    wallet: z.string().nullable(),
    thresholdBps: z.number(),
    direction: z.enum(["discount", "premium", "both"]),
    digest: z.boolean(),
    weekend: z.boolean(),
    quiet: z.object({ start: z.number(), end: z.number() }).nullable().optional(),
    timeZone: z.string().optional(),
  }),
]);
const errorSchema = z.object({ error: z.string() });

export type Status = z.infer<typeof statusSchema>;
type Linked = Extract<Status, { status: "linked" }>;
type Submit = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; link: string; expiresAt: number };
type Lookup = { key: string; result: { ok: true; data: Status } | { ok: false; message: string } };
type Conn = "none" | "checking" | "error" | "pending" | "ready" | "linked";

export function readManage(): string | null {
  const value = window.localStorage.getItem(MANAGE_KEY);
  return value && TOKEN.test(value) ? value : null;
}

function writeManage(value: string | null) {
  if (value) window.localStorage.setItem(MANAGE_KEY, value);
  else window.localStorage.removeItem(MANAGE_KEY);
  window.dispatchEvent(new Event(MANAGE_EVENT));
}

export function subscribeManage(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === MANAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(MANAGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(MANAGE_EVENT, onChange);
  };
}

async function call(method: string, manage: string | null, body?: unknown): Promise<{ ok: true; json: unknown } | { ok: false; message: string }> {
  let response: Response;
  try {
    response = await fetch("/api/alerts/personal", {
      method,
      headers: { "content-type": "application/json", ...(manage ? { "x-alerts-manage": manage } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: "Could not reach Parallax. Check your connection and try again." };
  }
  const json: unknown = await response.json().catch(() => null);
  if (response.ok) return { ok: true, json };
  const parsed = errorSchema.safeParse(json);
  return { ok: false, message: parsed.success ? parsed.data.error : "Something went wrong. Try again in a minute." };
}

export async function fetchPersonalStatus(manage: string): Promise<{ ok: true; data: Status } | { ok: false; message: string }> {
  const result = await call("GET", manage);
  const parsed = result.ok ? statusSchema.safeParse(result.json) : null;
  return parsed?.success ? { ok: true, data: parsed.data } : { ok: false, message: result.ok ? "Unexpected response." : result.message };
}

const DIRECTIONS: [FollowDirection, ReactNode][] = [
  [
    "discount",
    <>
      <span className="down" aria-hidden>
        ▼
      </span>{" "}
      Below
    </>,
  ],
  ["both", "Either"],
  [
    "premium",
    <>
      <span className="up" aria-hidden>
        ▲
      </span>{" "}
      Above
    </>,
  ],
];

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

const TelegramIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M14 2.5 1.8 7.3l4 1.4L12 4.5 7.4 9.6v3.6l2.2-2.4 2.8 2.1z" />
  </svg>
);

function Step({ n, title, hint, children }: { n: number; title: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="step" aria-labelledby={id}>
      <div className="step-h">
        <span className="num mono" aria-hidden>
          {n}
        </span>
        <div>
          <h3 id={id}>{title}</h3>
          {hint && <p>{hint}</p>}
        </div>
      </div>
      <div className="step-b">{children}</div>
    </section>
  );
}

function Switch({ checked, onChange, title, detail }: { checked: boolean; onChange(v: boolean): void; title: string; detail: string }) {
  return (
    <label className="sw">
      <input className="vh" type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="tx">
        <b>{title}</b>
        <span>{detail}</span>
      </span>
      <span className="track" aria-hidden>
        <span className="thumb" />
      </span>
    </label>
  );
}

export function PersonalSetup({
  companies,
  market,
  boardOk,
  asOf,
  searchRef,
  side,
}: {
  companies: AlertCompany[];
  market: MarketInfo | null;
  boardOk: boolean;
  asOf: number;
  searchRef: RefObject<HTMLInputElement | null>;
  side: ReactNode;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const { items: watched } = useWatchlist();
  const { publicKey, connected } = useWallet();
  const connectedAddress = connected && publicKey ? publicKey.toBase58() : null;
  const manage = useSyncExternalStore(subscribeManage, readManage, () => null);
  const byId = useMemo(() => new Map(companies.map((c) => [c.rwaId, c])), [companies]);
  const byTicker = useMemo(() => new Map(companies.map((c) => [c.ticker, c])), [companies]);

  const [extra, setExtra] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [wallet, setWallet] = useState("");
  const [bps, setBps] = useState("100");
  const [direction, setDirection] = useState<FollowDirection>("both");
  const [digest, setDigest] = useState(true);
  const [weekend, setWeekend] = useState(false);
  const [touched, setTouched] = useState(false);
  const [submit, setSubmit] = useState<Submit>({ status: "idle" });
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [seeded, setSeeded] = useState<string | null>(null);
  const [busy, setBusy] = useState<"wallet" | "all" | null>(null);
  const [forgetError, setForgetError] = useState("");
  const walletRef = useRef<HTMLInputElement>(null);
  const bpsRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLAnchorElement>(null);
  const ids = { pick: useId(), pickErr: useId(), wallet: useId(), walletErr: useId(), walletHelp: useId(), bps: useId(), bpsErr: useId(), bpsHelp: useId() };

  const lookupKey = manage ? `${manage}:${refresh}` : null;
  useEffect(() => {
    if (!manage || !lookupKey) return;
    let live = true;
    void fetchPersonalStatus(manage).then((result) => {
      if (live) setLookup({ key: lookupKey, result });
    });
    return () => {
      live = false;
    };
  }, [manage, lookupKey]);
  const current = lookup && lookup.key === lookupKey ? lookup.result : null;
  const linked: Linked | null = current?.ok && current.data.status === "linked" ? current.data : null;

  if (linked && manage && seeded !== manage) {
    const followedIds = linked.followed.map((t) => byTicker.get(t)?.rwaId).filter((id): id is string => !!id);
    setSeeded(manage);
    setExtra(followedIds);
    setExcluded(new Set([...watched].filter((id) => !followedIds.includes(id))));
    setBps(String(linked.thresholdBps));
    setDirection(linked.direction);
    setDigest(linked.digest);
    setWeekend(linked.weekend);
    setSubmit({ status: "idle" });
  }

  const conn: Conn = linked
    ? "linked"
    : submit.status === "ready"
      ? "ready"
      : !manage
        ? "none"
        : !current
          ? "checking"
          : !current.ok
            ? "error"
            : current.data.status === "pending"
              ? "pending"
              : "none";

  useEffect(() => {
    if (conn !== "ready" && conn !== "pending") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") setRefresh((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [conn]);

  const candidates = useMemo(() => {
    const list = [...new Set([...watched, ...extra])].filter((id) => byId.has(id));
    return list.map((id) => byId.get(id)!);
  }, [watched, extra, byId]);
  const selected = candidates.filter((c) => !excluded.has(c.rwaId));

  const trimmed = wallet.trim();
  const bpsValue = bps.trim() === "" ? NaN : Number(bps);
  const bpsProblem = Number.isInteger(bpsValue) && bpsValue >= MIN_THRESHOLD_BPS && bpsValue <= MAX_THRESHOLD_BPS ? "" : `Whole basis points from ${MIN_THRESHOLD_BPS} to ${MAX_THRESHOLD_BPS}.`;
  const walletProblem = trimmed === "" || BASE58.test(trimmed) ? "" : "Enter a Solana wallet address.";
  const keepsLinkedWallet = !!linked?.wallet && trimmed === "";
  const pickProblem =
    selected.length > MAX_FOLLOWS
      ? `Pick at most ${MAX_FOLLOWS} companies.`
      : selected.length === 0 && trimmed === ""
        ? "Pick a company or add a wallet."
        : "";

  const dirty =
    !!linked &&
    (!sameSet(
      selected.map((c) => c.ticker),
      linked.followed,
    ) ||
      bpsValue !== linked.thresholdBps ||
      direction !== linked.direction ||
      digest !== linked.digest ||
      weekend !== linked.weekend ||
      trimmed !== "");

  const edit = () => {
    if (submit.status !== "loading" && submit.status !== "idle") setSubmit({ status: "idle" });
  };

  const toggle = (id: string) => {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExcluded(next);
    edit();
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (pickProblem) return searchRef.current?.focus();
    if (walletProblem) return walletRef.current?.focus();
    if (bpsProblem) return bpsRef.current?.focus();
    setSubmit({ status: "loading" });
    const result = await call("POST", null, {
      rwaIds: selected.map((c) => c.rwaId),
      wallet: trimmed || null,
      thresholdBps: bpsValue,
      direction,
      digest,
      weekend,
    });
    const parsed = result.ok ? setupSchema.safeParse(result.json) : null;
    if (!parsed?.success) {
      setSubmit({ status: "error", message: result.ok ? "Unexpected response. Try again in a minute." : result.message });
      return;
    }
    writeManage(parsed.data.manageToken);
    setSubmit({ status: "ready", link: parsed.data.link, expiresAt: parsed.data.expiresAt });
    requestAnimationFrame(() => openRef.current?.focus());
  }

  async function forget(scope: "wallet" | "all") {
    if (!manage) return;
    setBusy(scope);
    setForgetError("");
    const result = await call("DELETE", manage, { scope });
    setBusy(null);
    if (!result.ok) return setForgetError(result.message);
    if (scope === "all") {
      writeManage(null);
      setSeeded(null);
    }
    setRefresh((n) => n + 1);
  }

  const status: RuleStatus = conn === "linked" ? (dirty ? "changed" : "active") : conn === "ready" || conn === "pending" ? "waiting" : "draft";
  const quiet = linked?.quiet ? quietLabel(linked.quiet, linked.timeZone ?? "America/New_York") : null;
  const summaryWallet = trimmed && !walletProblem ? `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}` : (linked?.wallet ?? null);
  const summaryCompanies = useMemo(() => {
    const held = linked ? linked.held.map((t) => byTicker.get(t)).filter((c): c is AlertCompany => !!c) : [];
    const seen = new Set<string>();
    return [...selected, ...held].filter((c) => (seen.has(c.rwaId) ? false : (seen.add(c.rwaId), true)));
  }, [selected, linked, byTicker]);

  const expires = submit.status === "ready" ? new Date(submit.expiresAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";

  return (
    <>
      <section className="card per" aria-labelledby="alert-per-h">
        <header className="per-h">
          <h2 id="alert-per-h">Personal alerts</h2>
          <p>One rule for the companies you follow and hold, sent to your Telegram.</p>
        </header>

        <form noValidate onSubmit={onSubmit} aria-labelledby="alert-per-h">
          <Step n={1} title="Telegram">
            <div className={`conn ${conn}`} aria-live="polite">
              <span className="tgi" aria-hidden>
                <TelegramIcon />
              </span>
              <div className="conn-tx">
                {conn === "linked" && linked ? (
                  <>
                    <b>Connected</b>
                    <span>
                      Following <span className="mono">{linked.followed.length}</span>
                      {linked.wallet && (
                        <>
                          , wallet <span className="mono">{linked.wallet}</span> holds <span className="mono">{linked.held.length}</span>
                        </>
                      )}
                    </span>
                  </>
                ) : conn === "ready" ? (
                  <>
                    <b>Open Telegram and tap Start</b>
                    <span>The link works once, until {expires}.</span>
                  </>
                ) : conn === "pending" ? (
                  <>
                    <b>Waiting for Start</b>
                    <span>Open your link in Telegram. Links expire after 30 minutes.</span>
                  </>
                ) : conn === "checking" ? (
                  <>
                    <b>Checking your connection</b>
                    <span className="skel-line" aria-hidden />
                  </>
                ) : conn === "error" && current && !current.ok ? (
                  <>
                    <b>Could not check your connection</b>
                    <span role="alert">{current.message}</span>
                  </>
                ) : (
                  <>
                    <b>Not connected</b>
                    <span>Set your rule below, then connect. No account or wallet needed.</span>
                  </>
                )}
              </div>
              <div className="conn-a">
                {conn === "linked" && linked && (
                  <>
                    {linked.wallet && (
                      <button type="button" className="chg" disabled={busy !== null} aria-busy={busy === "wallet"} onClick={() => forget("wallet")}>
                        {busy === "wallet" ? "Removing" : "Remove wallet"}
                      </button>
                    )}
                    <button type="button" className="chg dng" disabled={busy !== null} aria-busy={busy === "all"} onClick={() => forget("all")}>
                      {busy === "all" ? "Deleting" : "Delete everything"}
                    </button>
                  </>
                )}
                {(conn === "ready" || conn === "pending") && (
                  <button type="button" className="chg" onClick={() => setRefresh((n) => n + 1)}>
                    I tapped Start
                  </button>
                )}
                {conn === "error" && (
                  <button type="button" className="chg" onClick={() => setRefresh((n) => n + 1)}>
                    Retry
                  </button>
                )}
              </div>
              {forgetError && (
                <p className="ferr" role="alert">
                  {forgetError}
                </p>
              )}
            </div>
          </Step>

          <Step n={2} title="What you follow" hint="Your watchlist is preselected.">
            <fieldset className="fld">
              <legend>
                Companies{" "}
                <span className={`say mono${selected.length > MAX_FOLLOWS ? " over" : ""}`}>
                  {selected.length}/{MAX_FOLLOWS}
                </span>
              </legend>
              {candidates.length === 0 ? (
                <p className="help">No companies yet. Search below, or star them on Markets.</p>
              ) : (
                <div className="fchips">
                  {candidates.map((c) => (
                    <label key={c.rwaId} className="fchip" title={c.name}>
                      <input className="vh" type="checkbox" checked={!excluded.has(c.rwaId)} onChange={() => toggle(c.rwaId)} />
                      <Logo ticker={c.ticker} image={logoSrc(c)} size={20} />
                      <b className="mono">{c.ticker}</b>
                      <span className="fc-ck" aria-hidden>
                        <svg viewBox="0 0 16 16">
                          <path d="m3.5 8.5 3 3 6-7" />
                        </svg>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              <Picker
                id={ids.pick}
                companies={companies}
                error={touched ? pickProblem : ""}
                errorId={ids.pickErr}
                inputRef={searchRef}
                onPick={(c) => {
                  setExtra((list) => (list.includes(c.rwaId) ? list : [...list, c.rwaId]));
                  setExcluded((set) => {
                    const next = new Set(set);
                    next.delete(c.rwaId);
                    return next;
                  });
                  edit();
                }}
              />
              <span className="err" id={ids.pickErr}>
                {touched ? pickProblem : ""}
              </span>
            </fieldset>

            <div className="fld">
              <label className="lbl" htmlFor={ids.wallet}>
                Holdings wallet <span className="say">optional, read only</span>
              </label>
              <div className="wl">
                <input
                  className="inp mono"
                  ref={walletRef}
                  id={ids.wallet}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Solana wallet address"
                  value={wallet}
                  aria-describedby={`${ids.walletHelp} ${ids.walletErr}`}
                  aria-invalid={touched && walletProblem ? true : undefined}
                  onChange={(e) => {
                    setWallet(e.target.value);
                    edit();
                  }}
                  onBlur={() => setTouched(true)}
                />
                {connectedAddress && connectedAddress !== trimmed && (
                  <button type="button" className="chg" onClick={() => setWallet(connectedAddress)}>
                    Use connected
                  </button>
                )}
                {trimmed && (
                  <button type="button" className="chg" aria-label="Clear wallet" onClick={() => setWallet("")}>
                    Clear
                  </button>
                )}
              </div>
              <span className="help" id={ids.walletHelp}>
                {keepsLinkedWallet ? `Linked wallet ${linked!.wallet} is removed on update unless you paste it again.` : "Alerts on any verified token it holds."}
              </span>
              <span className="err" id={ids.walletErr}>
                {touched ? walletProblem : ""}
              </span>
            </div>
          </Step>

          <Step n={3} title="When to ping you" hint="Only while the US market is open.">
            <div className="grid2">
              <div className="fld">
                <label className="lbl" htmlFor={ids.bps}>
                  Gap at least
                </label>
                <div className="unit">
                  <input
                    className="inp mono"
                    ref={bpsRef}
                    id={ids.bps}
                    type="number"
                    inputMode="numeric"
                    min={MIN_THRESHOLD_BPS}
                    max={MAX_THRESHOLD_BPS}
                    step={5}
                    value={bps}
                    aria-describedby={`${ids.bpsHelp} ${ids.bpsErr}`}
                    aria-invalid={touched && bpsProblem ? true : undefined}
                    onChange={(e) => {
                      setBps(e.target.value);
                      edit();
                    }}
                    onBlur={() => setTouched(true)}
                  />
                  <em>bps</em>
                </div>
                <Quick
                  values={BPS_CHIPS}
                  current={bps}
                  label="Quick gap"
                  onPick={(v) => {
                    setBps(String(v));
                    edit();
                  }}
                  format={(v) => v}
                />
                <span className="err" id={ids.bpsErr}>
                  {touched ? bpsProblem : ""}
                </span>
                {!bpsProblem && (
                  <span className="help" id={ids.bpsHelp}>
                    = <Roll value={`${(bpsValue / 100).toFixed(2)}%`} /> from the real price
                  </span>
                )}
              </div>
              <fieldset className="fld">
                <legend>Direction</legend>
                <div className="seg3">
                  {DIRECTIONS.map(([value, label]) => (
                    <label key={value}>
                      <input
                        className="vh"
                        type="radio"
                        name="per-direction"
                        value={value}
                        checked={direction === value}
                        onChange={() => {
                          setDirection(value);
                          edit();
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            <fieldset className="fld">
              <legend>Also send</legend>
              <div className="sws">
                <Switch
                  checked={digest}
                  onChange={(v) => {
                    setDigest(v);
                    edit();
                  }}
                  title="Open digest"
                  detail="Your gaps, 15 min before NYSE opens"
                />
                <Switch
                  checked={weekend}
                  onChange={(v) => {
                    setWeekend(v);
                    edit();
                  }}
                  title="Weekend Signal"
                  detail="When it locks and when it is scored"
                />
              </div>
            </fieldset>

            <div className="quiet">
              <span className="lbl">Quiet hours</span>
              <span className="val">{quiet ?? "Off"}</span>
              <span className="hint">
                Set in Telegram with <code>/quiet 22-7</code>
              </span>
            </div>
          </Step>

          <footer className="per-foot">
            <div className="foot-tx" aria-live="polite">
              {submit.status === "error" ? (
                <span className="ferr" role="alert">
                  {submit.message}
                </span>
              ) : conn === "ready" ? (
                <span>Tap Start in the bot to turn it on. Editing above discards this link.</span>
              ) : conn === "linked" ? (
                <span>{dirty ? "Updating sends a new link. Your current rule stays until you tap Start." : "Your rule is live. Change anything above to update it."}</span>
              ) : (
                <span>Opens a one-time link to the Parallax bot.</span>
              )}
            </div>
            {conn === "ready" && submit.status === "ready" ? (
              <a className="btn pri" href={submit.link} target="_blank" rel="noopener noreferrer" ref={openRef}>
                <TelegramIcon />
                Open Telegram
              </a>
            ) : (
              <button className="btn pri" type="submit" disabled={submit.status === "loading" || (conn === "linked" && !dirty)} aria-busy={submit.status === "loading"}>
                <TelegramIcon />
                {submit.status === "loading" ? (
                  "Creating link"
                ) : conn === "linked" ? (
                  "Update in Telegram"
                ) : selected.length === 0 ? (
                  "Connect Telegram"
                ) : (
                  <>
                    Connect <Roll value={String(selected.length)} /> {selected.length === 1 ? "company" : "companies"}
                  </>
                )}
              </button>
            )}
          </footer>
        </form>
      </section>

      <aside className="rail">
        <RuleSummary
          status={status}
          companies={summaryCompanies}
          wallet={summaryWallet}
          heldCount={linked && !trimmed ? linked.held.length : null}
          bps={bpsProblem ? NaN : bpsValue}
          direction={direction}
          digest={digest}
          weekend={weekend}
          quiet={quiet}
          market={market}
          boardOk={boardOk}
          asOf={asOf}
          refreshing={refreshing}
          onRefresh={() => startRefresh(() => router.refresh())}
        />
        {side}
      </aside>
    </>
  );
}
