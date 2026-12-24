import { randomUUID } from "node:crypto";
import { after } from "next/server";
import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import { getState, setState } from "@/lib/db/repo";
import type { Asset } from "@/lib/domain/types";
import { runEdges, type EdgesResult } from "@/lib/opportunities/run";
import { isAuthorizedCron } from "@/lib/recorder/auth";
import { lateRunDue, slotDecision } from "@/lib/recorder/cadence";

// Off-hours, edges run the minute after the snapshot slot so they read fresh snapshots.
const EDGES_OFFSET_MINUTES = 1;
import { jupiterClient } from "@/lib/sources/jupiter/client";

export const maxDuration = 60;

async function computeOnce(started: number): Promise<EdgesResult & { durationMs: number }> {
  const db = sql();
  try {
    const result = await runEdges({ db, registry: registry as Asset[], jupiter: jupiterClient(), holder: randomUUID() }, started);
    const summary = { ...result, durationMs: Date.now() - started };
    if (result.status === "ok") await setState(db, "edges_last_run", { ...summary, startedAt: started });
    return summary;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error("edges run failed:", message);
    await setState(db, "edges_last_error", { at: started, message }).catch(() => undefined);
    throw error;
  }
}

async function slotDue(started: number): Promise<boolean> {
  const decision = slotDecision(started, EDGES_OFFSET_MINUTES);
  if (decision.kind !== "late") return decision.kind === "run";
  try {
    const last = await getState<{ startedAt?: number }>(sql(), "edges_last_run");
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
      return Response.json(await computeOnce(started));
    } catch {
      return Response.json({ error: "edges run failed" }, { status: 500 });
    }
  }

  after(() => computeOnce(started).catch(() => undefined));
  return Response.json({ status: "accepted" }, { status: 202 });
}
