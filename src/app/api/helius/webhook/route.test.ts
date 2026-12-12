import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

function request(): Request {
  return new Request("https://parallax.test/api/helius/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "x".repeat(40) },
    body: "[]",
  });
}

describe("POST /api/helius/webhook", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("answers 503 without reading the body when the webhook secret or Telegram is not configured", async () => {
    vi.stubEnv("HELIUS_WEBHOOK_SECRET", "");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi");
    vi.stubEnv("TELEGRAM_BOT_USERNAME", "ParallaxAlertsBot");
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "t".repeat(40));
    const noSecret = request();
    expect((await POST(noSecret)).status).toBe(503);
    expect(noSecret.bodyUsed).toBe(false);

    vi.stubEnv("HELIUS_WEBHOOK_SECRET", "short");
    expect((await POST(request())).status).toBe(503);

    vi.stubEnv("HELIUS_WEBHOOK_SECRET", "x".repeat(40));
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    const noTelegram = request();
    expect((await POST(noTelegram)).status).toBe(503);
    expect(noTelegram.bodyUsed).toBe(false);
  });
});
