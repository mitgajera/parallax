import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { insertSnapshots, setState, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { getWeekendSignal } from "@/lib/queries/weekend";
import type { MemoSender, SignatureState, SignedMemo } from "@/lib/sources/solana/memo";
import { sha256Hex } from "./commit";
import { MAX_ATTEMPTS, RETRY_AFTER_MS, reconcileCommits, runWeekendCommit } from "./run-commit";

const db = await connectTestDb("test_weekend_commit");

const FRI_CLOSE = Date.parse("2026-12-04T21:00:00Z");
const MON_OPEN = Date.parse("2026-12-07T14:30:00Z");
const LOCK = MON_OPEN - 15 * 60_000;
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const SITE = "https://parallax.test";
const min = 60_000;

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [{ coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "x", issuerName: "xStocks", mint: NVDAX }],
  },
];

function snap(at: number, overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: at,
    mint: NVDAX,
    rwaId: "nvidia",
    tokenPriceUsd: 140,
    multiplier: null,
    liquidityUsd: 500_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 138.81,
    referenceObservedAt: FRI_CLOSE,
    referenceSource: "finnhub",
    referenceOpen: null,
    referencePreviousClose: null,
    session: "closed",
    closedReason: "weekend",
    gapPct: null,
    verdict: "drift",
    driftReason: "market_closed",
    ...overrides,
  };
}

interface FakeChain {
  height: number;
  failSends: number;
  landOnFailure: boolean;
  blockTime: number | null;
}

function fakeChain(options: Partial<FakeChain> = {}) {
  const chain: FakeChain = { height: 100, failSends: 0, landOnFailure: false, blockTime: LOCK + 2 * min, ...options };
  const signed: SignedMemo[] = [];
  const broadcasts: string[] = [];
  const landed = new Map<string, SignatureState>();
  const sender: MemoSender = {
    signer: "Signer1111111111111111111111111111111111111",
    async sign(memo: string) {
      const transaction = { signature: `sig${signed.length + 1}`, rawTransaction: Buffer.from(memo).toString("base64"), lastValidBlockHeight: chain.height + 150 };
      signed.push(transaction);
      return transaction;
    },
    async send(transaction: SignedMemo) {
      broadcasts.push(transaction.signature);
      if (chain.failSends > 0) {
        chain.failSends--;
        if (chain.landOnFailure) landed.set(transaction.signature, "confirmed");
        throw new Error("rpc down");
      }
      landed.set(transaction.signature, "confirmed");
    },
    async status(signature: string) {
      const state = landed.get(signature) ?? "unknown";
      return { state, blockTime: state === "confirmed" ? chain.blockTime : null };
    },
    async blockHeight() {
      return chain.height;
    },
  };
  return { chain, sender, signed, broadcasts, landed };
}

async function commitRow() {
  const [row] = await db!<
    { payload: string; sha256: string; memo: string; status: string; signature: string | null; attempts: number; block_time: Date | null }[]
  >`SELECT payload, sha256, memo, status, signature, attempts, block_time FROM weekend_commits`;
  return row;
}

describe.runIf(db)("runWeekendCommit (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
    await setState(conn, "holidays", { holidays: [] });
    await insertSnapshots(conn, [
      snap(FRI_CLOSE - 50 * min, { tokenPriceUsd: 150, session: "open", referenceObservedAt: FRI_CLOSE - 50 * min }),
      snap(FRI_CLOSE + 4 * min, { tokenPriceUsd: 140 }),
      snap(LOCK - 20 * min, { tokenPriceUsd: 133 }),
      snap(LOCK + 5 * min, { tokenPriceUsd: 150 }),
      snap(MON_OPEN + 3 * min, {
        session: "open",
        referencePrice: 128.07,
        referenceObservedAt: MON_OPEN + 2 * min,
        referenceOpen: 133.375,
        referencePreviousClose: 138.81,
      }),
    ]);
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("does nothing before the lock or in the last two minutes before the open", async () => {
    const { sender, broadcasts } = fakeChain();
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK - min)).toEqual({ status: "idle" });
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, MON_OPEN - 2 * min)).toEqual({ status: "idle" });
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, MON_OPEN)).toEqual({ status: "idle" });
    expect(broadcasts).toEqual([]);
  });

  it("commits the forecast as of the lock, once, and scores the committed numbers even if data changes later", async () => {
    const { sender, broadcasts } = fakeChain();
    const result = await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + 6 * min);
    expect(result).toEqual({ status: "confirmed", closeDate: "2026-12-04", signature: "sig1" });
    expect(broadcasts).toEqual(["sig1"]);

    const row = await commitRow();
    expect(row).toMatchObject({ status: "confirmed", signature: "sig1" });
    expect(row.block_time?.getTime()).toBe(LOCK + 2 * min);
    expect(row.sha256).toBe(sha256Hex(row.payload));
    const committedMove = JSON.parse(row.payload).forecasts[0].impliedMovePct;
    expect(committedMove).toBeCloseTo((133 / 140 - 1) * 100, 3);

    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + 7 * min)).toMatchObject({ status: "confirmed" });
    expect(broadcasts).toHaveLength(1);

    await insertSnapshots(conn, [snap(LOCK - 2 * min, { tokenPriceUsd: 126 })]);
    const data = await getWeekendSignal(conn, MON_OPEN + 60 * min);
    const [weekend] = data.weekends;
    expect(weekend.commit).toMatchObject({ status: "confirmed", signature: "sig1", count: 1, landedBeforeOpen: true });
    const [scored] = weekend.rows;
    expect(scored.status).toBe("scored");
    if (scored.status !== "scored") return;
    expect(scored.impliedMovePct).toBeCloseTo(committedMove, 8);
    expect(scored.impliedMovePct).not.toBeCloseTo((126 / 140 - 1) * 100, 1);
  });

  it("rebroadcasts the same signed transaction after a failed send instead of signing a new one", async () => {
    const { sender, signed, broadcasts } = fakeChain({ failSends: 1 });
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min)).toMatchObject({ status: "failed", error: "rpc down" });
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min + 10_000)).toMatchObject({ status: "confirmed", signature: "sig1" });
    expect(signed).toHaveLength(1);
    expect(broadcasts).toEqual(["sig1", "sig1"]);
    expect(await commitRow()).toMatchObject({ status: "confirmed", signature: "sig1", attempts: 2 });
  });

  it("recognises a transaction that landed despite a send error", async () => {
    const { sender, signed, broadcasts } = fakeChain({ failSends: 1, landOnFailure: true });
    await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min);
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + 2 * min)).toMatchObject({ status: "confirmed", signature: "sig1" });
    expect(signed).toHaveLength(1);
    expect(broadcasts).toEqual(["sig1"]);
  });

  it("signs a new transaction only once the old blockhash has expired", async () => {
    const { chain, sender, signed } = fakeChain({ failSends: 1 });
    await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min);
    chain.height += 1000;
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + 2 * min)).toMatchObject({ status: "confirmed", signature: "sig2" });
    expect(signed).toHaveLength(2);
    expect(signed[1].rawTransaction).toBe(signed[0].rawTransaction);
  });

  it("waits out a recent in-flight attempt before touching it", async () => {
    const { sender, broadcasts } = fakeChain();
    await conn`
      INSERT INTO weekend_commits (close_at, close_date, open_at, lock_at, payload, sha256, memo, status, attempts, last_attempt_at)
      VALUES (${new Date(FRI_CLOSE)}, '2026-12-04', ${new Date(MON_OPEN)}, ${new Date(LOCK)}, '{}', ${sha256Hex("{}")}, 'm', 'sending', 1, ${new Date(LOCK + min)})`;
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min + 30_000)).toMatchObject({ status: "busy" });
    expect(broadcasts).toEqual([]);
    expect(await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min + RETRY_AFTER_MS + 1)).toMatchObject({ status: "confirmed" });
  });

  it("stops after the attempt cap", async () => {
    const { chain, sender, broadcasts } = fakeChain({ failSends: 100 });
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      chain.height += 1000;
      await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min + i * 10_000);
    }
    expect(broadcasts).toHaveLength(MAX_ATTEMPTS);
    expect(await commitRow()).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  });

  it("reconciles a memo that landed after the runner gave up, but does not score one that landed after the open", async () => {
    const { chain, sender, landed } = fakeChain({ failSends: 1 });
    await runWeekendCommit({ db: conn, sender, site: SITE }, LOCK + min);
    landed.set("sig1", "confirmed");
    chain.blockTime = MON_OPEN + 5_000;
    expect(await reconcileCommits({ db: conn, sender }, MON_OPEN + 10 * min)).toBe(1);
    expect(await commitRow()).toMatchObject({ status: "confirmed", signature: "sig1" });

    const [weekend] = (await getWeekendSignal(conn, MON_OPEN + 60 * min)).weekends;
    expect(weekend.commit).toMatchObject({ status: "confirmed", landedBeforeOpen: false });
    expect(weekend.rows[0].status).toBe("scored");
    if (weekend.rows[0].status !== "scored") return;
    expect(weekend.rows[0].impliedMovePct).toBeCloseTo((133 / 140 - 1) * 100, 8);
  });

  it("does not let a stale attempt overwrite a newer one", async () => {
    const { sender } = fakeChain();
    await conn`
      INSERT INTO weekend_commits (close_at, close_date, open_at, lock_at, payload, sha256, memo, status, attempts, last_attempt_at)
      VALUES (${new Date(FRI_CLOSE)}, '2026-12-04', ${new Date(MON_OPEN)}, ${new Date(LOCK)}, '{}', ${sha256Hex("{}")}, 'm', 'sending', 3, ${new Date(LOCK)})`;
    await conn`UPDATE weekend_commits SET last_attempt_at = ${new Date(LOCK - RETRY_AFTER_MS)}`;
    const result = await runWeekendCommit(
      {
        db: conn,
        sender: {
          ...sender,
          async sign(memo: string) {
            await conn`UPDATE weekend_commits SET attempts = attempts + 1`;
            return sender.sign(memo);
          },
        },
        site: SITE,
      },
      LOCK + min,
    );
    expect(result).toMatchObject({ status: "busy" });
    expect((await commitRow()).signature).toBeNull();
  });
});
