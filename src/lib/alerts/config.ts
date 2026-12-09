import { isBotToken } from "@/lib/sources/telegram";

export const DEFAULT_SITE_URL = "https://parallax-v1.vercel.app";

export interface AlertsConfig {
  botToken: string;
  botUsername: string;
  webhookSecret: string;
  siteUrl: string;
}

export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const value = env.SITE_URL?.trim();
  if (!value) return DEFAULT_SITE_URL;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.hostname === "localhost" ? url.origin : DEFAULT_SITE_URL;
  } catch {
    return DEFAULT_SITE_URL;
  }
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
