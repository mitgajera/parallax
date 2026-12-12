import { describe, expect, it, vi } from "vitest";
import { createTelegramClient, isBotToken, limitHtml, MAX_MESSAGE_LENGTH, TelegramError } from "./telegram";

const TOKEN = "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi";

function fakeFetch(status = 200, body: unknown = { ok: true }) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const impl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json(body, { status });
  });
  return { calls, impl: impl as unknown as typeof fetch };
}

describe("telegram client", () => {
  it("sends HTML with an inline keyboard and no link previews", async () => {
    const { calls, impl } = fakeFetch();
    const keyboard = [[{ text: "Trade", url: "https://parallax.test/trade/x" }], [{ text: "Off", callback_data: "off:1" }]];
    await createTelegramClient(TOKEN, impl).sendMessage(42, "<b>hi</b>", keyboard);
    expect(calls[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(calls[0].body).toEqual({
      chat_id: 42,
      text: "<b>hi</b>",
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: keyboard },
    });
  });

  it("omits an empty keyboard", async () => {
    const { calls, impl } = fakeFetch();
    await createTelegramClient(TOKEN, impl).sendMessage(42, "hi", []);
    expect(calls[0].body).not.toHaveProperty("reply_markup");
  });

  it("answers a callback query with a short toast", async () => {
    const { calls, impl } = fakeFetch();
    const client = createTelegramClient(TOKEN, impl);
    await client.answerCallbackQuery("q1", "x".repeat(300));
    await client.answerCallbackQuery("q2");
    expect(calls[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/answerCallbackQuery`);
    expect(calls[0].body).toEqual({ callback_query_id: "q1", text: "x".repeat(200) });
    expect(calls[1].body).toEqual({ callback_query_id: "q2" });
  });

  it("classifies failures without putting the token in the error", async () => {
    const blocked = fakeFetch(403, { ok: false, error_code: 403, description: "bot was blocked" });
    const error = await createTelegramClient(TOKEN, blocked.impl).sendMessage(1, "x").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TelegramError);
    expect(error).toMatchObject({ status: 403, chatUnavailable: true });
    expect(String((error as Error).message)).not.toContain(TOKEN);

    const down = vi.fn(async () => Promise.reject(new Error(`connect failed ${TOKEN}`))) as unknown as typeof fetch;
    const network = await createTelegramClient(TOKEN, down).sendMessage(1, "x").catch((caught: unknown) => caught);
    expect(network).toMatchObject({ status: 0, chatUnavailable: false });
    expect(String((network as Error).message)).not.toContain(TOKEN);
  });

  it("refuses an invalid token", () => {
    expect(isBotToken("nope")).toBe(false);
    expect(() => createTelegramClient("nope")).toThrow(RangeError);
  });
});

describe("limitHtml", () => {
  it("leaves short messages alone", () => {
    expect(limitHtml("<b>a</b>")).toBe("<b>a</b>");
  });

  it("cuts long messages on a line break and closes open tags", () => {
    const body = Array.from({ length: 400 }, (_, i) => `row ${i} &amp; more`).join("\n");
    const html = `<b>title</b>\n<pre>${body}</pre>`;
    const cut = limitHtml(html);
    expect(cut.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(cut.endsWith("…</pre>")).toBe(true);
    expect(cut).not.toMatch(/&[a-z]*\n/);
  });
});
