import { z } from "zod";
import { heliusRequest } from "./http";
import { webhookListSchema, webhookSchema } from "./schemas";

export const HELIUS_API_BASE = "https://api-mainnet.helius-rpc.com";
export const MAX_WEBHOOK_ADDRESSES = 25_000;
export const WEBHOOK_TRANSACTION_TYPES = ["SWAP", "TRANSFER"];

export type HeliusWebhook = z.infer<typeof webhookSchema>;

export interface WebhookTarget {
  webhookUrl: string;
  authHeader: string;
  addresses: string[];
}

export type SyncOutcome =
  | { action: "created" | "updated"; webhookId: string; addresses: number }
  | { action: "unchanged"; webhookId: string; addresses: number }
  | { action: "deleted"; webhookId: string; addresses: 0 }
  | { action: "none"; addresses: 0 };

export interface WebhookAdmin {
  list(): Promise<HeliusWebhook[]>;
  get(webhookId: string): Promise<HeliusWebhook>;
  sync(target: WebhookTarget): Promise<SyncOutcome>;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((value) => set.has(value));
}

export function findOwnWebhook(webhooks: HeliusWebhook[], webhookUrl: string): HeliusWebhook | null {
  return webhooks.find((hook) => hook.webhookURL === webhookUrl) ?? null;
}

export function needsUpdate(hook: HeliusWebhook, target: WebhookTarget): boolean {
  return (
    hook.webhookType !== "enhanced" ||
    !sameSet(hook.transactionTypes ?? [], WEBHOOK_TRANSACTION_TYPES) ||
    !sameSet(hook.accountAddresses ?? [], target.addresses) ||
    hook.authHeader !== target.authHeader
  );
}

export function createWebhookAdmin(apiKey: string, fetchImpl: typeof fetch = fetch): WebhookAdmin {
  const key = `api-key=${encodeURIComponent(apiKey)}`;
  const url = (path: string) => `${HELIUS_API_BASE}/v0/webhooks${path}?${key}`;

  function list(): Promise<HeliusWebhook[]> {
    return heliusRequest({ operation: "listWebhooks", url: url(""), schema: webhookListSchema, fetchImpl });
  }

  // The list view omits accountAddresses, so read the webhook itself to compare addresses.
  function get(webhookId: string): Promise<HeliusWebhook> {
    return heliusRequest({ operation: "getWebhook", url: url(`/${encodeURIComponent(webhookId)}`), schema: webhookSchema, fetchImpl });
  }

  async function sync(target: WebhookTarget): Promise<SyncOutcome> {
    const addresses = [...new Set(target.addresses)].sort().slice(0, MAX_WEBHOOK_ADDRESSES);
    const wanted = { ...target, addresses };
    const listed = findOwnWebhook(await list(), target.webhookUrl);
    const existing = listed && addresses.length > 0 ? await get(listed.webhookID) : listed;
    if (addresses.length === 0) {
      if (!existing) return { action: "none", addresses: 0 };
      await heliusRequest({ operation: "deleteWebhook", url: url(`/${encodeURIComponent(existing.webhookID)}`), method: "DELETE", schema: z.unknown(), fetchImpl });
      return { action: "deleted", webhookId: existing.webhookID, addresses: 0 };
    }
    if (existing && !needsUpdate(existing, wanted)) return { action: "unchanged", webhookId: existing.webhookID, addresses: addresses.length };
    const body = {
      webhookURL: target.webhookUrl,
      transactionTypes: WEBHOOK_TRANSACTION_TYPES,
      accountAddresses: addresses,
      webhookType: "enhanced",
      authHeader: target.authHeader,
      txnStatus: "success",
    };
    const saved = await heliusRequest({
      operation: existing ? "editWebhook" : "createWebhook",
      url: existing ? url(`/${encodeURIComponent(existing.webhookID)}`) : url(""),
      method: existing ? "PUT" : "POST",
      body,
      schema: webhookSchema,
      fetchImpl,
    });
    return { action: existing ? "updated" : "created", webhookId: saved.webhookID, addresses: addresses.length };
  }

  return { list, get, sync };
}
