import { siteUrl } from "@/lib/site";
import { isBotToken } from "@/lib/sources/telegram";

export { DEFAULT_SITE_URL, siteUrl } from "@/lib/site";

export interface AlertsConfig {
  botToken: string;
  botUsername: string;
  webhookSecret: string;
  siteUrl: string;
}

export function alertsConfig(env: Record<string, string | undefined> = process.env): AlertsConfig | null {
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
  const botUsername = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!isBotToken(botToken)) return null;
  if (!botUsername || !/^[A-Za-z][A-Za-z0-9_]{3,30}bot$/i.test(botUsername)) return null;
  if (!webhookSecret || !/^[A-Za-z0-9_-]{32,256}$/.test(webhookSecret)) return null;
  return { botToken, botUsername, webhookSecret, siteUrl: siteUrl(env) };
}
