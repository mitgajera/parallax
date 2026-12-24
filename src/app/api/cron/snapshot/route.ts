import { randomUUID } from "node:crypto";
import { after } from "next/server";
import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import { getState, setState } from "@/lib/db/repo";
import { alertsConfig } from "@/lib/alerts/config";
import { runAlerts, subjectIndex } from "@/lib/alerts/run";
import { defaultWalletReader } from "@/lib/alerts/wallet";
import { syncWalletsIfDirty } from "@/lib/alerts/wallet-sync-after";
import { solanaRpcUrl } from "@/lib/env";
import { createTelegramClient } from "@/lib/sources/telegram";
import type { Asset } from "@/lib/domain/types";
import { isAuthorizedCron } from "@/lib/recorder/auth";
import { lateRunDue, slotDecision } from "@/lib/recorder/cadence";
import { pruneIfDue } from "@/lib/recorder/retention";
import { rollupIfDue } from "@/lib/recorder/rollup";
import { runRecorder, type RecorderResult } from "@/lib/recorder/run";
import { coinGeckoClient } from "@/lib/sources/coingecko/client";
import { finnhubClient } from "@/lib/sources/finnhub/client";
import { jupiterClient } from "@/lib/sources/jupiter/client";
import { createMemoSender, parseSignerSecret } from "@/lib/sources/solana/memo";
import { siteUrl } from "@/lib/site";
import { reconcileCommits, runWeekendCommit } from "@/lib/weekend/run-commit";

export const maxDuration = 60;

const subjects = subjectIndex(registry as Asset[]);

async function alertOnce(): Promise<void> {
  const config = alertsConfig();
  if (!config) return;
  try {
    const result = await runAlerts(
      { db: sql(), telegram: createTelegramClient(config.botToken), subjects, siteUrl: config.siteUrl, wallets: defaultWalletReader() },
      Date.now(),
    );
    if (result.fired > 0 || result.expiredPending > 0) console.info("alerts run:", result);
  } catch (error) {
    console.error("alerts run failed:", { name: error instanceof Error ? error.name : "unknown" });
  }
}

async function commitOnce(): Promise<void> {
  const signer = parseSignerSecret(process.env.FORECAST_SIGNER_SECRET);
  if (!signer) return;
  try {
    const deps = { db: sql(), sender: createMemoSender(signer, solanaRpcUrl()), site: siteUrl() };
    const result = await runWeekendCommit(deps, Date.now());
    if (result.status !== "idle") console.info("weekend commit:", result);
    const reconciled = await reconcileCommits(deps, Date.now());
    if (reconciled > 0) console.info("weekend commit reconciled:", reconciled);
  } catch (error) {
    console.error("weekend commit failed:", { name: error instanceof Error ? error.name : "unknown" });
  }
}

async function pruneOnce(): Promise<void> {
  try {
    const rolled = await rollupIfDue(sql(), Date.now());
    if (rolled) console.info("snapshots rolled up:", rolled.rows);
  } catch (error) {
    console.error("snapshot rollup failed:", { name: error instanceof Error ? error.name : "unknown" });
    return;
  }
  try {
    const deleted = await pruneIfDue(sql(), Date.now());
    if (deleted) console.info("snapshots pruned:", deleted);
  } catch (error) {
    console.error("snapshot prune failed:", { name: error instanceof Error ? error.name : "unknown" });
  }
}

async function recordOnce(started: number): Promise<RecorderResult & { durationMs: number }> {
  const db = sql();
  try {
    const result = await runRecorder(
      {
        db,
        registry: registry as Asset[],
        jupiter: jupiterClient(),
        finnhub: finnhubClient(),
        coingecko: coinGeckoClient(),
        holder: randomUUID(),
      },
      started,
    );
    const summary = { ...result, durationMs: Date.now() - started };
    if (result.status === "ok") {
      await setState(db, "last_run", { ...summary, startedAt: started });
      await alertOnce();
      await commitOnce();
      await pruneOnce();
    }
    return summary;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error("recorder run failed:", message);
    await setState(db, "last_error", { at: started, message }).catch(() => undefined);
    throw error;
  }
}

async function slotDue(started: number): Promise<boolean> {
  const decision = slotDecision(started);
  if (decision.kind !== "late") return decision.kind === "run";
  try {
    const last = await getState<{ startedAt?: number }>(sql(), "last_run");
    return lateRunDue(decision.slotStart, last?.startedAt);
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  const authorization = request.headers.get("authorization");
  if (!isAuthorizedCron(authorization, process.env.CRON_SECRET)) {
    const value = (authorization ?? "").trim();
    console.warn("cron auth rejected:", {
      headerPresent: authorization !== null,
      startsWithBearer: /^bearer\s/i.test(value),
      valueLength: value.length,
    });
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  const params = new URL(request.url).searchParams;
  if (params.get("force") !== "1" && !(await slotDue(started))) {
    return Response.json({ status: "skipped", reason: "outside market hours" });
  }
  if (params.get("sync") === "1") {
    try {
      const summary = await recordOnce(started);
      await syncWalletsIfDirty();
      return Response.json(summary);
    } catch {
      return Response.json({ error: "recorder run failed" }, { status: 500 });
    }
  }

  after(() =>
    recordOnce(started)
      .catch(() => undefined)
      .then(syncWalletsIfDirty),
  );
  return Response.json({ status: "accepted" }, { status: 202 });
}
