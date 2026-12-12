import { BOT_COMMANDS } from "../src/lib/alerts/commands";

const API = "https://api.telegram.org";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function call(token: string, method: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${API}/bot${token}/${method}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await response.json().catch(() => null)) as { ok?: boolean; result?: unknown; description?: string } | null;
  if (!json?.ok) throw new Error(`${method} failed: ${json?.description ?? response.status}`);
  return json.result;
}

async function main() {
  const token = required("TELEGRAM_BOT_TOKEN");
  const mode = process.argv[2] ?? "info";
  if (!["info", "set", "commands"].includes(mode)) throw new Error("Usage: telegram:webhook [info|set|commands]");
  if (mode === "commands") {
    await call(token, "setMyCommands", { commands: BOT_COMMANDS, scope: { type: "all_private_chats" } });
    const commands = (await call(token, "getMyCommands", { scope: { type: "all_private_chats" } })) as { command: string }[];
    console.log(`Command menu set: ${commands.map((c) => `/${c.command}`).join(" ")}`);
    return;
  }
  if (mode === "set") {
    const siteUrl = new URL(required("SITE_URL"));
    if (siteUrl.protocol !== "https:") throw new Error("SITE_URL must be https for a Telegram webhook");
    const secret = required("TELEGRAM_WEBHOOK_SECRET");
    if (secret.length < 32) throw new Error("TELEGRAM_WEBHOOK_SECRET must be at least 32 characters");
    await call(token, "setWebhook", {
      url: new URL("/api/telegram/webhook", siteUrl).toString(),
      secret_token: secret,
      allowed_updates: ["message", "callback_query", "my_chat_member"],
      drop_pending_updates: true,
    });
    console.log("Webhook set");
  }
  const info = (await call(token, "getWebhookInfo")) as Record<string, unknown>;
  console.log({
    url: info.url,
    pending: info.pending_update_count,
    lastError: info.last_error_message ?? null,
    lastErrorAt: typeof info.last_error_date === "number" ? new Date(info.last_error_date * 1000).toISOString() : null,
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
