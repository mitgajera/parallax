import { z } from "zod";

export const TELEGRAM_TIMEOUT_MS = 8_000;
export const MAX_MESSAGE_LENGTH = 4096;
export const MAX_CALLBACK_DATA_BYTES = 64;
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

export type InlineButton = { text: string; url: string } | { text: string; callback_data: string };
export type InlineKeyboard = InlineButton[][];

export interface TelegramClient {
  sendMessage(chatId: number, html: string, keyboard?: InlineKeyboard): Promise<void>;
}

export interface TelegramBotClient extends TelegramClient {
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
}

export function isBotToken(value: string | undefined): value is string {
  return typeof value === "string" && BOT_TOKEN.test(value);
}

const TAG = /<(\/?)(b|i|code|pre|a)(?:\s[^>]*)?>/g;

// Messages are HTML with every dynamic value escaped, so the only tags are our own. Cut on a line break and close what is open.
export function limitHtml(html: string, max = MAX_MESSAGE_LENGTH): string {
  if (html.length <= max) return html;
  const budget = max - 40;
  const breakAt = html.lastIndexOf("\n", budget);
  const head = html.slice(0, breakAt > 0 ? breakAt : budget).replace(/<[^>]*$/, "").replace(/&[a-z]*$/, "");
  const open: string[] = [];
  for (const match of head.matchAll(TAG)) {
    if (match[1]) open.pop();
    else open.push(match[2]);
  }
  return `${head}\n…${open.reverse().map((tag) => `</${tag}>`).join("")}`;
}

export function createTelegramClient(botToken: string, fetchImpl: typeof fetch = fetch): TelegramBotClient {
  if (!isBotToken(botToken)) throw new RangeError("Invalid Telegram bot token");

  async function call(method: string, body: Record<string, unknown>): Promise<void> {
    let response: Response;
    try {
      response = await fetchImpl(`https://api.telegram.org/bot${botToken}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
      });
    } catch {
      throw new TelegramError(0, false);
    }
    const parsed = sendResponseSchema.safeParse(await response.json().catch(() => null));
    if (response.ok && parsed.success && parsed.data.ok) return;
    const status = parsed.success ? (parsed.data.error_code ?? response.status) : response.status;
    throw new TelegramError(status, status === 403 || (status === 400 && /chat not found/i.test(parsed.data?.description ?? "")));
  }

  return {
    sendMessage(chatId, html, keyboard) {
      return call("sendMessage", {
        chat_id: chatId,
        text: limitHtml(html),
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...(keyboard && keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
      });
    },
    answerCallbackQuery(callbackQueryId, text) {
      return call("answerCallbackQuery", { callback_query_id: callbackQueryId, ...(text ? { text: text.slice(0, 200) } : {}) });
    },
  };
}
