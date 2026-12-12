import { describe, expect, it, vi } from "vitest";
import { createWebhookAdmin, HELIUS_API_BASE, type HeliusWebhook } from "./webhook-admin";

const KEY = "test-key-0000-0000-0000";
const URL_OURS = "https://parallax.example/api/helius/webhook";
const SECRET = "s".repeat(40);
const A = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const B = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

interface Call {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

function fakeHelius(webhooks: HeliusWebhook[]) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method, path: url.pathname, body });
    expect(url.origin).toBe(HELIUS_API_BASE);
    expect(url.searchParams.get("api-key")).toBe(KEY);
    if (method === "GET" && url.pathname === "/v0/webhooks") return Response.json(webhooks.map((hook) => ({ ...hook, accountAddresses: undefined })));
    if (method === "GET") return Response.json(webhooks.find((hook) => url.pathname.endsWith(`/${hook.webhookID}`)) ?? null);
    if (method === "DELETE") return new Response(null, { status: 200 });
    return Response.json({ webhookID: method === "POST" ? "new-id" : url.pathname.split("/").pop(), ...body });
  });
  return { calls, fetchImpl };
}

const ours = (overrides: Partial<HeliusWebhook> = {}): HeliusWebhook => ({
  webhookID: "hook-1",
  webhookURL: URL_OURS,
  webhookType: "enhanced",
  transactionTypes: ["TRANSFER", "SWAP"],
  accountAddresses: [A, B],
  authHeader: SECRET,
  ...overrides,
});

describe("helius webhook admin", () => {
  it("creates one enhanced webhook when none exists for our URL", async () => {
    const helius = fakeHelius([{ webhookID: "other", webhookURL: "https://elsewhere.example/hook" }]);
    const outcome = await createWebhookAdmin(KEY, helius.fetchImpl).sync({ webhookUrl: URL_OURS, authHeader: SECRET, addresses: [B, A, A] });
    expect(outcome).toEqual({ action: "created", webhookId: "new-id", addresses: 2 });
    expect(helius.calls[1]).toEqual({
      method: "POST",
      path: "/v0/webhooks",
      body: { webhookURL: URL_OURS, transactionTypes: ["SWAP", "TRANSFER"], accountAddresses: [A, B].sort(), webhookType: "enhanced", authHeader: SECRET, txnStatus: "success" },
    });
  });

  it("leaves a matching webhook alone and edits one that drifted", async () => {
    const same = fakeHelius([ours()]);
    expect(await createWebhookAdmin(KEY, same.fetchImpl).sync({ webhookUrl: URL_OURS, authHeader: SECRET, addresses: [B, A] })).toEqual({
      action: "unchanged",
      webhookId: "hook-1",
      addresses: 2,
    });
    expect(same.calls.map((c) => c.method + " " + c.path)).toEqual(["GET /v0/webhooks", "GET /v0/webhooks/hook-1"]);

    for (const drift of [ours({ accountAddresses: [A] }), ours({ authHeader: "old".repeat(12) }), ours({ authHeader: undefined }), ours({ webhookType: "raw" }), ours({ transactionTypes: ["ANY"] })]) {
      const helius = fakeHelius([drift]);
      const outcome = await createWebhookAdmin(KEY, helius.fetchImpl).sync({ webhookUrl: URL_OURS, authHeader: SECRET, addresses: [A, B] });
      expect(outcome).toEqual({ action: "updated", webhookId: "hook-1", addresses: 2 });
      expect(helius.calls[1]).toMatchObject({ method: "GET", path: "/v0/webhooks/hook-1" });
      expect(helius.calls[2]).toMatchObject({ method: "PUT", path: "/v0/webhooks/hook-1", body: { accountAddresses: [A, B].sort() } });
    }
  });

  it("deletes our webhook when no wallet is linked and does nothing when there is none", async () => {
    const helius = fakeHelius([ours()]);
    expect(await createWebhookAdmin(KEY, helius.fetchImpl).sync({ webhookUrl: URL_OURS, authHeader: SECRET, addresses: [] })).toEqual({
      action: "deleted",
      webhookId: "hook-1",
      addresses: 0,
    });
    expect(helius.calls[1]).toMatchObject({ method: "DELETE", path: "/v0/webhooks/hook-1" });
    const empty = fakeHelius([]);
    expect(await createWebhookAdmin(KEY, empty.fetchImpl).sync({ webhookUrl: URL_OURS, authHeader: SECRET, addresses: [] })).toEqual({ action: "none", addresses: 0 });
    expect(empty.calls).toHaveLength(1);
  });

  it("fails on an unexpected list shape without leaking the key", async () => {
    const admin = createWebhookAdmin(KEY, vi.fn(async () => Response.json({ webhooks: KEY })));
    const error = await admin.list().catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "HeliusError" });
    expect((error as Error).message).not.toContain(KEY);
  });
});
