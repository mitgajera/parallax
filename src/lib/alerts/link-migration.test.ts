import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createSql } from "@/lib/db/client";
import { migrate, MIGRATIONS_DIR } from "@/lib/db/migrate";
import { connectTestDb } from "@/lib/db/test-db";

const LINK_MIGRATION = "0007_alert_account_link.sql";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const probe = await connectTestDb("test_alert_link_migration");
const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/parallax_test";

describe.runIf(probe)("0007 account link migration (requires local Postgres: pnpm db:up)", () => {
  afterAll(() => probe!.end({ timeout: 5 }));

  it("drops pending setups and manage tokens, keeps existing chats and their wallets unowned", async () => {
    const schema = "test_alert_link_upgrade";
    await probe!.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
    const dir = await mkdtemp(path.join(tmpdir(), "parallax-migrations-"));
    const db = createSql(TEST_URL, { max: 1, searchPath: schema });
    try {
      for (const file of (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql") && f < LINK_MIGRATION)) {
        await copyFile(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
      }
      await migrate(db, dir);
      await db`INSERT INTO assets (rwa_id, name, ticker, asset_class) VALUES ('tesla', 'Tesla', 'TSLA', 'stock'), ('nvidia', 'Nvidia', 'NVDA', 'stock')`;
      await db`
        INSERT INTO alert_chats (chat_id, wallet, manage_token_hash) VALUES
          (1, ${WALLET}, ${"d".repeat(64)}), (2, ${WALLET}, NULL), (3, NULL, NULL)`;
      await db`
        INSERT INTO alert_follows (chat_id, rwa_id, followed, held) VALUES
          (1, 'tesla', false, true), (1, 'nvidia', true, true), (2, 'tesla', false, true)`;
      await db`
        INSERT INTO alert_setups (link_token_hash, manage_token_hash, creator_hash, rwa_ids, threshold_bps, direction, digest, weekend, expires_at)
        VALUES (${"a".repeat(64)}, ${"b".repeat(64)}, 'c', '{tesla}', 100, 'both', false, false, now() + interval '5 minutes')`;

      await copyFile(path.join(MIGRATIONS_DIR, LINK_MIGRATION), path.join(dir, LINK_MIGRATION));
      expect(await migrate(db, dir)).toEqual([LINK_MIGRATION]);

      expect(await db`SELECT chat_id::int AS chat, wallet, privy_user_id, chat_name FROM alert_chats ORDER BY chat_id`).toEqual([
        { chat: 1, wallet: WALLET, privy_user_id: null, chat_name: null },
        { chat: 2, wallet: WALLET, privy_user_id: null, chat_name: null },
        { chat: 3, wallet: null, privy_user_id: null, chat_name: null },
      ]);
      expect(await db`SELECT chat_id::int AS chat, rwa_id, followed, held FROM alert_follows ORDER BY chat_id, rwa_id`).toEqual([
        { chat: 1, rwa_id: "nvidia", followed: true, held: true },
        { chat: 1, rwa_id: "tesla", followed: false, held: true },
        { chat: 2, rwa_id: "tesla", followed: false, held: true },
      ]);
      expect(await db`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
      expect(await db`SELECT table_name FROM information_schema.columns WHERE table_schema = ${schema} AND column_name = 'manage_token_hash'`).toEqual([]);
      await db`INSERT INTO alert_chats (chat_id, privy_user_id) VALUES (4, 'did:privy:abc')`;
      await expect(db`UPDATE alert_chats SET privy_user_id = 'did:privy:abc' WHERE chat_id = 1`).rejects.toMatchObject({ code: "23505" });
    } finally {
      await db.end({ timeout: 5 });
      await probe!.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await rm(dir, { recursive: true, force: true });
    }
  });
});
