import { verifiedWallets } from "@/lib/alerts/trade-repo";
import { explicitSiteOrigin, HELIUS_WEBHOOK_PATH, syncWalletWebhook, walletSyncConfig } from "@/lib/alerts/wallet-sync";
import { createSql } from "@/lib/db/client";
import { heliusApiKey, heliusWebhookSecret } from "@/lib/env";
import { createWebhookAdmin, findOwnWebhook } from "@/lib/sources/helius/webhook-admin";

async function main() {
  const mode = process.argv[2] ?? "info";
  if (!["info", "sync"].includes(mode)) throw new Error("Usage: helius:webhook [info|sync]");
  const apiKey = heliusApiKey();
  if (!apiKey) throw new Error("HELIUS_API_KEY is not set or invalid");
  const origin = explicitSiteOrigin(process.env);
  if (!origin) throw new Error("Set SITE_URL explicitly to the public https origin the webhook should call");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const webhookUrl = `${origin}${HELIUS_WEBHOOK_PATH}`;
  const db = createSql(databaseUrl, { max: 1 });
  try {
    if (mode === "sync") {
      const config = walletSyncConfig();
      if (!config) throw new Error("HELIUS_WEBHOOK_SECRET must be 32+ characters of A-Z, a-z, 0-9, _ or -");
      console.log("Sync:", await syncWalletWebhook(db, config, Date.now, { manual: true }));
    }
    const admin = createWebhookAdmin(apiKey);
    const webhooks = await admin.list();
    const listed = findOwnWebhook(webhooks, webhookUrl);
    const own = listed ? await admin.get(listed.webhookID) : null;
    const wallets = await verifiedWallets(db);
    const secret = heliusWebhookSecret();
    console.log({
      webhookUrl,
      webhooksOnAccount: webhooks.length,
      verifiedWallets: wallets.length,
      webhook: own
        ? {
            id: own.webhookID,
            type: own.webhookType ?? null,
            transactionTypes: own.transactionTypes ?? [],
            addresses: own.accountAddresses?.length ?? 0,
            addressesMatchDb: (own.accountAddresses ?? []).length === wallets.length && wallets.every((w) => own.accountAddresses?.includes(w)),
            authHeaderMatches: secret !== null && own.authHeader === secret,
          }
        : null,
    });
  } finally {
    await db.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
