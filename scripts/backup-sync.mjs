// Keeps the Supabase standby in step with production (Neon).
// Small tables are replaced whole; snapshots are appended by id and trimmed to the last 7 days;
// hourly summaries are re-copied from the last synced hour and around production's thinning cutoff.
// Env: DATABASE_URL (source), BACKUP_DATABASE_URL (standby), SUPABASE_CA_CERT (PEM, verifies the standby).
import { readFile } from "node:fs/promises";
import postgres from "postgres";

// Supabase Free caps the database at 500 MB, so the standby keeps fewer days of raw snapshots than
// production; the hourly summaries still cover the older history.
const KEEP_DAYS = 4;
const HOUR = 3_600_000;
const THIN_FROM_DAYS = 34;
const THIN_TO_DAYS = 30;
const REPLACED = [
  "alert_chats",
  "helius_webhook_sync",
  "alert_follows",
  "alerts",
  "alert_events",
  "alert_setups",
  "opportunities",
  "recorder_state",
  "reference_quotes",
  "schema_migrations",
  "wallet_proofs",
  "wallet_trade_notices",
  "weekend_commits",
];
const UPSERTED = { assets: "rwa_id", asset_tokens: "mint" };

const srcHost = new URL(must("DATABASE_URL")).hostname;
const dstHost = new URL(must("BACKUP_DATABASE_URL")).hostname;
if (srcHost === dstHost || !/\.supabase\.(com|co)$/.test(dstHost) || /\.supabase\.(com|co)$/.test(srcHost)) {
  throw new Error("BACKUP_DATABASE_URL must point at the Supabase standby and DATABASE_URL at production");
}

const src = postgres(must("DATABASE_URL"), { max: 1, ssl: "require" });
const dst = postgres(must("BACKUP_DATABASE_URL"), {
  max: 1,
  ssl: { ca: must("SUPABASE_CA_CERT"), rejectUnauthorized: true },
});

function must(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function copy(fromSql, intoTable, tx) {
  let total = 0;
  for await (const rows of src.unsafe(fromSql).cursor(2000)) {
    await tx.unsafe(
      `INSERT INTO ${intoTable} OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_recordset(null::${intoTable}, ($1::text)::json)`,
      [JSON.stringify(rows)],
    );
    total += rows.length;
  }
  return total;
}

async function columns(table, tx) {
  const rows = await tx`
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = ${table} order by ordinal_position`;
  return rows.map((r) => r.column_name);
}

try {
  const [{ exists }] = await dst`select to_regclass('public.snapshot_hourly') is not null as exists`;
  if (!exists) await dst.unsafe(await readFile("db/migrations/0009_snapshot_hourly.sql", "utf8"));

  await dst.begin(async (tx) => {
    for (const [table, key] of Object.entries(UPSERTED)) {
      const cols = await columns(table, tx);
      await tx.unsafe(`CREATE TEMP TABLE tmp_${table} (LIKE public.${table}) ON COMMIT DROP`);
      await copy(`SELECT * FROM public.${table}`, `tmp_${table}`, tx);
      const set = cols.filter((c) => c !== key).map((c) => `${c} = EXCLUDED.${c}`).join(", ");
      await tx.unsafe(
        `INSERT INTO public.${table} SELECT * FROM tmp_${table} ON CONFLICT (${key}) DO UPDATE SET ${set}`,
      );
    }
    for (const table of [...REPLACED].reverse()) await tx.unsafe(`DELETE FROM public.${table}`);
    for (const table of REPLACED) await copy(`SELECT * FROM public.${table}`, `public.${table}`, tx);
  });

  const [{ max }] = await dst`select coalesce(max(id), 0)::bigint as max from public.snapshots`;
  const since = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
  await dst.begin(async (tx) => {
    await copy(
      `SELECT * FROM public.snapshots WHERE id > ${BigInt(max)} AND observed_at > '${since}' ORDER BY id`,
      "public.snapshots",
      tx,
    );
    await tx`delete from public.snapshots where observed_at <= ${since}`;
  });

  const [{ tail }] = await dst`select max(hour) - interval '3 hours' as tail from public.snapshot_hourly`;
  const thinFrom = new Date(Date.now() - THIN_FROM_DAYS * 24 * HOUR).toISOString();
  const thinTo = new Date(Date.now() - THIN_TO_DAYS * 24 * HOUR).toISOString();
  await dst.begin(async (tx) => {
    const tailFrom = tail ? tail.toISOString() : new Date(0).toISOString();
    await tx`delete from public.snapshot_hourly where hour >= ${tailFrom}::timestamptz or (hour >= ${thinFrom} and hour < ${thinTo})`;
    await copy(
      `SELECT * FROM public.snapshot_hourly WHERE hour >= '${tailFrom}' OR (hour >= '${thinFrom}' AND hour < '${thinTo}' AND hour < '${tailFrom}')`,
      "public.snapshot_hourly",
      tx,
    );
    const [{ first }] = await src`select min(hour) as first from public.snapshot_hourly`;
    if (first) await tx`delete from public.snapshot_hourly where hour < ${first}`;
  });

  for (const t of ["alert_events", "alert_setups", "alerts", "snapshots"]) {
    await dst.unsafe(`select setval('public.${t}_id_seq', greatest((select max(id) from public.${t}), 1))`);
  }

  const [src7] = await src`select count(*)::int n from public.snapshots where observed_at > ${since}`;
  const [dst7] = await dst`select count(*)::int n, max(observed_at) latest from public.snapshots`;
  const [size] = await dst`select pg_size_pretty(pg_database_size(current_database())) sz`;
  const [hp] = await src`select count(*)::int n from public.snapshot_hourly`;
  let [hd] = await dst`select count(*)::int n from public.snapshot_hourly`;
  if (Math.abs(hd.n - hp.n) > hp.n * 0.01) {
    await dst.begin(async (tx) => {
      await tx`delete from public.snapshot_hourly`;
      await copy("SELECT * FROM public.snapshot_hourly", "public.snapshot_hourly", tx);
    });
    [hd] = await dst`select count(*)::int n from public.snapshot_hourly`;
  }
  console.log(`hourly summaries: production ${hp.n}, standby ${hd.n}`);
  if (Math.abs(hd.n - hp.n) > hp.n * 0.01) throw new Error("standby is missing more than 1% of hourly summaries");
  console.log(`snapshots: production ${src7.n}, standby ${dst7.n}, latest ${dst7.latest?.toISOString()}, size ${size.sz}`);
  if (dst7.n < src7.n * 0.99) throw new Error("standby is missing more than 1% of recent snapshots");
} finally {
  await src.end({ timeout: 5 });
  await dst.end({ timeout: 5 });
}
