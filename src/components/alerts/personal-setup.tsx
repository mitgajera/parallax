"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { type FormEvent, useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { useWatchlist } from "@/components/watchlist";
import { MAX_FOLLOWS, MAX_THRESHOLD_BPS, MIN_THRESHOLD_BPS } from "@/lib/alerts/model";
import { type AlertCompany, logoSrc, Picker, Quick } from "./parts";

type Direction = "discount" | "premium" | "both";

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
  }),
]);
const errorSchema = z.object({ error: z.string() });

type Status = z.infer<typeof statusSchema>;
type Submit = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; link: string; expiresAt: number };
type Lookup = { key: string; result: { ok: true; data: Status } | { ok: false; message: string } };

function readManage(): string | null {
  const value = window.localStorage.getItem(MANAGE_KEY);
  return value && TOKEN.test(value) ? value : null;
}

function writeManage(value: string | null) {
  if (value) window.localStorage.setItem(MANAGE_KEY, value);
  else window.localStorage.removeItem(MANAGE_KEY);
  window.dispatchEvent(new Event(MANAGE_EVENT));
}

function subscribeManage(onChange: () => void): () => void {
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

const DIRECTIONS: [Direction, string][] = [
  ["discount", "▼ Below"],
  ["both", "Both"],
  ["premium", "▲ Above"],
];

function Linked({ status, manage, onChanged }: { status: Extract<Status, { status: "linked" }>; manage: string; onChanged(): void }) {
  const [busy, setBusy] = useState<"wallet" | "all" | null>(null);
  const [error, setError] = useState("");
  const forget = async (scope: "wallet" | "all") => {
    setBusy(scope);
    setError("");
    const result = await call("DELETE", manage, { scope });
    setBusy(null);
    if (!result.ok) return setError(result.message);
    if (scope === "all") writeManage(null);
    onChanged();
  };
  const direction = status.direction === "both" ? "above or below" : status.direction === "discount" ? "below" : "above";
  return (
    <div className="lnk" aria-live="polite">
      <p>
        <b>Linked to Telegram.</b> Following <span className="mono">{status.followed.length}</span>
        {status.wallet ? (
          <>
            , wallet <span className="mono">{status.wallet}</span> with <span className="mono">{status.held.length}</span> held
          </>
        ) : null}
        . Trigger <span className="mono">{status.thresholdBps}</span> bps {direction}. Digest {status.digest ? "on" : "off"}, Weekend {status.weekend ? "on" : "off"}.
      </p>
      <div className="acts">
        {status.wallet && (
          <button type="button" className="chg" disabled={busy !== null} aria-busy={busy === "wallet"} onClick={() => forget("wallet")}>
            {busy === "wallet" ? "Removing" : "Remove wallet"}
          </button>
        )}
        <button type="button" className="chg dng" disabled={busy !== null} aria-busy={busy === "all"} onClick={() => forget("all")}>
          {busy === "all" ? "Deleting" : "Delete everything"}
        </button>
      </div>
      {error && (
        <p className="ferr" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function PersonalSetup({ companies }: { companies: AlertCompany[] }) {
  const { items: watched } = useWatchlist();
  const { publicKey, connected } = useWallet();
  const connectedAddress = connected && publicKey ? publicKey.toBase58() : null;
  const manage = useSyncExternalStore(subscribeManage, readManage, () => null);
  const byId = useMemo(() => new Map(companies.map((c) => [c.rwaId, c])), [companies]);

  const [extra, setExtra] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [wallet, setWallet] = useState("");
  const [bps, setBps] = useState("100");
  const [direction, setDirection] = useState<Direction>("both");
  const [digest, setDigest] = useState(true);
  const [weekend, setWeekend] = useState(false);
  const [touched, setTouched] = useState(false);
  const [submit, setSubmit] = useState<Submit>({ status: "idle" });
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [refresh, setRefresh] = useState(0);
  const ids = { pick: useId(), pickErr: useId(), wallet: useId(), walletErr: useId(), bps: useId(), bpsErr: useId() };

  const lookupKey = manage ? `${manage}:${refresh}` : null;
  useEffect(() => {
    if (!manage || !lookupKey) return;
    let live = true;
    void call("GET", manage).then((result) => {
      if (!live) return;
      const parsed = result.ok ? statusSchema.safeParse(result.json) : null;
      setLookup({
        key: lookupKey,
        result: parsed?.success ? { ok: true, data: parsed.data } : { ok: false, message: result.ok ? "Unexpected response." : result.message },
      });
    });
    return () => {
      live = false;
    };
  }, [manage, lookupKey]);
  const current = lookup && lookup.key === lookupKey ? lookup.result : null;

  const candidates = useMemo(() => {
    const ids = [...new Set([...watched, ...extra])].filter((id) => byId.has(id));
    return ids.map((id) => byId.get(id)!);
  }, [watched, extra, byId]);
  const selected = candidates.filter((c) => !excluded.has(c.rwaId));

  const trimmed = wallet.trim();
  const bpsValue = bps.trim() === "" ? NaN : Number(bps);
  const bpsProblem = Number.isInteger(bpsValue) && bpsValue >= MIN_THRESHOLD_BPS && bpsValue <= MAX_THRESHOLD_BPS ? "" : `Whole basis points from ${MIN_THRESHOLD_BPS} to ${MAX_THRESHOLD_BPS}.`;
  const walletProblem = trimmed === "" || BASE58.test(trimmed) ? "" : "Enter a Solana wallet address.";
  const pickProblem =
    selected.length > MAX_FOLLOWS ? `Pick at most ${MAX_FOLLOWS} companies.` : selected.length === 0 && trimmed === "" ? "Pick a company or add a wallet." : "";

  const toggle = (id: string) => {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExcluded(next);
    setSubmit({ status: "idle" });
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (pickProblem || walletProblem || bpsProblem) return;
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
  }

  const linked = current?.ok && current.data.status === "linked" ? current.data : null;

  return (
    <section className="card per" aria-labelledby="alert-per-h">
      <div className="per-h">
        <h2 id="alert-per-h">Personal</h2>
        <p>One rule for every company you follow or hold. Fires per company on a tradable gap.</p>
      </div>

      {manage && !current && (
        <p className="help" aria-busy="true">
          Checking your Telegram link
        </p>
      )}
      {current && !current.ok && (
        <p className="ferr" role="alert">
          {current.message}{" "}
          <button type="button" className="chg" onClick={() => setRefresh((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {linked && manage && <Linked status={linked} manage={manage} onChanged={() => setRefresh((n) => n + 1)} />}
      {current?.ok && current.data.status === "pending" && submit.status !== "ready" && (
        <p className="help">Waiting for you to tap Start in Telegram. Links expire after 30 minutes.</p>
      )}

      <form className="per-f" noValidate onSubmit={onSubmit} aria-label="Personal alert setup">
        <div className="col">
          <fieldset className="fld">
            <legend>
              Companies{" "}
              <span className="say mono">
                {selected.length}/{MAX_FOLLOWS}
              </span>
            </legend>
            {candidates.length === 0 ? (
              <p className="help">Your watchlist is empty. Star companies on the board, or add them here.</p>
            ) : (
              <div className="fchips">
                {candidates.map((c) => (
                  <label key={c.rwaId} className="fchip">
                    <input className="vh" type="checkbox" checked={!excluded.has(c.rwaId)} onChange={() => toggle(c.rwaId)} />
                    <Logo ticker={c.ticker} image={logoSrc(c)} size={20} />
                    <b className="mono">{c.ticker}</b>
                  </label>
                ))}
              </div>
            )}
            <Picker
              id={ids.pick}
              companies={companies}
              error={touched ? pickProblem : ""}
              errorId={ids.pickErr}
              onPick={(c) => {
                setExtra((list) => (list.includes(c.rwaId) ? list : [...list, c.rwaId]));
                setExcluded((set) => {
                  const next = new Set(set);
                  next.delete(c.rwaId);
                  return next;
                });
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
                id={ids.wallet}
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="Solana wallet address"
                value={wallet}
                aria-describedby={ids.walletErr}
                aria-invalid={touched && walletProblem ? true : undefined}
                onChange={(e) => setWallet(e.target.value)}
                onBlur={() => setTouched(true)}
              />
              {connectedAddress && connectedAddress !== trimmed && (
                <button type="button" className="chg" onClick={() => setWallet(connectedAddress)}>
                  Use connected
                </button>
              )}
              {trimmed && (
                <button type="button" className="chg" aria-label="Remove wallet" onClick={() => setWallet("")}>
                  Remove
                </button>
              )}
            </div>
            <span className="err" id={ids.walletErr}>
              {touched ? walletProblem : ""}
            </span>
          </div>
        </div>
        <div className="col">
          <div className="grid2">
            <div className="fld">
              <label className="lbl" htmlFor={ids.bps}>
                Gap at least
              </label>
              <div className="unit">
                <input
                  className="inp mono"
                  id={ids.bps}
                  type="number"
                  inputMode="numeric"
                  min={MIN_THRESHOLD_BPS}
                  max={MAX_THRESHOLD_BPS}
                  step={5}
                  value={bps}
                  aria-describedby={ids.bpsErr}
                  aria-invalid={touched && bpsProblem ? true : undefined}
                  onChange={(e) => setBps(e.target.value)}
                  onBlur={() => setTouched(true)}
                />
                <em>bps</em>
              </div>
              <Quick values={BPS_CHIPS} current={bps} label="Quick gap" onPick={(v) => setBps(String(v))} format={(v) => <>{v} <span className="say">bps</span></>} />
              <span className="err" id={ids.bpsErr}>
                {touched ? bpsProblem : ""}
              </span>
            </div>
            <fieldset className="fld">
              <legend>Direction</legend>
              <div className="seg3" role="radiogroup">
                {DIRECTIONS.map(([value, label]) => (
                  <label key={value}>
                    <input className="vh" type="radio" name="per-direction" value={value} checked={direction === value} onChange={() => setDirection(value)} />
                    <span className={value === "discount" ? "down" : value === "premium" ? "up" : undefined}>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <fieldset className="fld">
            <legend>Also send</legend>
            <div className="tg2">
              <label className="opt">
                <input className="vh" type="checkbox" checked={digest} onChange={(e) => setDigest(e.target.checked)} />
                <span className="tx">
                  <b>Open digest</b>
                  <span>15 min before NYSE opens, your gaps</span>
                </span>
                <span className="ck" aria-hidden>
                  <svg viewBox="0 0 16 16">
                    <path d="m3.5 8.5 3 3 6-7" />
                  </svg>
                </span>
              </label>
              <label className="opt">
                <input className="vh" type="checkbox" checked={weekend} onChange={(e) => setWeekend(e.target.checked)} />
                <span className="tx">
                  <b>Weekend Signal</b>
                  <span>When it locks and when it is scored</span>
                </span>
                <span className="ck" aria-hidden>
                  <svg viewBox="0 0 16 16">
                    <path d="m3.5 8.5 3 3 6-7" />
                  </svg>
                </span>
              </label>
            </div>
          </fieldset>

        </div>

        {submit.status === "error" && (
          <p className="ferr" role="alert">
            {submit.message}
          </p>
        )}

        {submit.status === "ready" ? (
          <div className="ready" aria-live="polite">
            <a className="btn pri" href={submit.link} target="_blank" rel="noopener noreferrer">
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="M14 2.5 1.8 7.3l4 1.4L12 4.5 7.4 9.6v3.6l2.2-2.4 2.8 2.1z" />
              </svg>
              Turn on in Telegram
            </a>
            <p className="fine">
              Tap Start in the bot. The link works once until{" "}
              {new Date(submit.expiresAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}. Linking again replaces this chat&apos;s follows.{" "}
              <button type="button" className="chg" onClick={() => setRefresh((n) => n + 1)}>
                I tapped Start
              </button>
            </p>
          </div>
        ) : (
          <div className="sub">
            <button className="btn pri" type="submit" disabled={submit.status === "loading"} aria-busy={submit.status === "loading"}>
              {submit.status === "loading" ? (
                "Creating link"
              ) : selected.length === 0 ? (
                "Link to Telegram"
              ) : (
                <>
                  Link <Roll value={String(selected.length)} /> {selected.length === 1 ? "company" : "companies"} to Telegram
                </>
              )}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
