import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createSql } from "@/lib/db/client";
import { migrate, MIGRATIONS_DIR } from "@/lib/db/migrate";
import { connectTestDb } from "@/lib/db/test-db";

const NOTICE_MIGRATION = "0008_wallet_trade_notices.sql";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SIG = `${"5".repeat(86)}ab`;
const probe = await connectTestDb("test_trade_notice_migration");
const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/parallax_test";

const OTHER = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

describe.runIf(probe)("0008 wallet trade notice migration (requires local Postgres: pnpm db:up)", () => {
  afterAll(() => probe!.end({ timeout: 5 }));

  it("keeps existing chats unverified, adds dedupe, proofs and sync state, and guards verified wallets", async () => {
    const schema = "test_trade_notice_upgrade";
    await probe!.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
    const dir = await mkdtemp(path.join(tmpdir(), "parallax-migrations-"));
    const db = createSql(TEST_URL, { max: 1, searchPath: schema });
    try {
      for (const file of (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql") && f < NOTICE_MIGRATION)) {
        await copyFile(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
      }
      await migrate(db, dir);
      await db`INSERT INTO alert_chats (chat_id, wallet) VALUES (1, ${WALLET}), (2, NULL)`;

      await copyFile(path.join(MIGRATIONS_DIR, NOTICE_MIGRATION), path.join(dir, NOTICE_MIGRATION));
      expect(await migrate(db, dir)).toEqual([NOTICE_MIGRATION]);

      expect(await db`SELECT chat_id::int AS chat, wallet, verified_wallet FROM alert_chats ORDER BY chat_id`).toEqual([
        { chat: 1, wallet: WALLET, verified_wallet: null },
        { chat: 2, wallet: null, verified_wallet: null },
      ]);
      expect(await db`SELECT dirty_version::int AS dirty, synced_version::int AS synced FROM helius_webhook_sync`).toEqual([{ dirty: 1, synced: 0 }]);
      await expect(db`UPDATE alert_chats SET verified_wallet = ${WALLET} WHERE chat_id = 1`).rejects.toMatchObject({ code: "23514" });
      await db`UPDATE alert_chats SET verified_wallet = ${WALLET}, wallet_verified_at = now() WHERE chat_id = 1`;
      expect(await db`SELECT dirty_version::int AS dirty FROM helius_webhook_sync`).toEqual([{ dirty: 2 }]);
      await db`UPDATE alert_chats SET wallet = ${OTHER} WHERE chat_id = 1`;
      expect(await db`SELECT verified_wallet, wallet_verified_at FROM alert_chats WHERE chat_id = 1`).toEqual([{ verified_wallet: null, wallet_verified_at: null }]);
      await expect(db`INSERT INTO wallet_proofs (nonce_hash, privy_user_id, chat_id, wallet, message, expires_at) VALUES ('x', 'did:privy:a', 1, ${WALLET}, 'm', now())`).rejects.toMatchObject({ code: "23514" });
      expect(await db`INSERT INTO wallet_trade_notices (signature, chat_id) VALUES (${SIG}, 1) ON CONFLICT DO NOTHING RETURNING 1`).toHaveLength(1);
      expect(await db`INSERT INTO wallet_trade_notices (signature, chat_id) VALUES (${SIG}, 1) ON CONFLICT DO NOTHING RETURNING 1`).toHaveLength(0);
      expect(await db`INSERT INTO wallet_trade_notices (signature, chat_id) VALUES (${SIG}, 2) ON CONFLICT DO NOTHING RETURNING 1`).toHaveLength(1);
      await expect(db`INSERT INTO wallet_trade_notices (signature, chat_id) VALUES ('not-a-signature', 1)`).rejects.toMatchObject({ code: "23514" });
      const indexes = await db<{ indexname: string }[]>`SELECT indexname FROM pg_indexes WHERE schemaname = ${schema} AND indexname IN ('wallet_trade_notices_created_idx', 'alert_chats_verified_wallet_idx') ORDER BY indexname`;
      expect(indexes.map((row) => row.indexname)).toEqual(["alert_chats_verified_wallet_idx", "wallet_trade_notices_created_idx"]);
    } finally {
      await db.end({ timeout: 5 });
      await probe!.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await rm(dir, { recursive: true, force: true });
    }
  });
});
