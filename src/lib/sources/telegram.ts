import { z } from "zod";

export const TELEGRAM_TIMEOUT_MS = 8_000;
const BOT_TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;

const sendResponseSchema = z.object({
  ok: z.boolean(),
  error_code: z.number().optional(),
  description: z.string().optional(),
});

export class TelegramError extends Error {
  constructor(
    readonly status: number,
    readonly chatUnavailable: boolean,
  ) {
    super(`Telegram send failed with ${status}`);
    this.name = "TelegramError";
  }
}

export interface TelegramClient {
  sendMessage(chatId: number, text: string): Promise<void>;
}

export function isBotToken(value: string | undefined): value is string {
  return typeof value === "string" && BOT_TOKEN.test(value);
}

export function createTelegramClient(botToken: string, fetchImpl: typeof fetch = fetch): TelegramClient {
  if (!isBotToken(botToken)) throw new RangeError("Invalid Telegram bot token");
  return {
    async sendMessage(chatId, text) {
      let response: Response;
      try {
        response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }),
          signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
        });
      } catch {
        throw new TelegramError(0, false);
      }
      const parsed = sendResponseSchema.safeParse(await response.json().catch(() => null));
      if (response.ok && parsed.success && parsed.data.ok) return;
      const status = parsed.success ? (parsed.data.error_code ?? response.status) : response.status;
      throw new TelegramError(status, status === 403 || (status === 400 && /chat not found/i.test(parsed.data?.description ?? "")));
    },
  };
}
