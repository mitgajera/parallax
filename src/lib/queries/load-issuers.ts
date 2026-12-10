import { sql } from "@/lib/db/client";
import { getIssuerTracking, type IssuerTrackingData } from "@/lib/queries/issuers";

export const ISSUER_CACHE_MS = 10 * 60 * 1000;

export type IssuerLoad = ({ status: "ok" } & IssuerTrackingData) | { status: "error" };

let cached: { at: number; data: Promise<IssuerTrackingData> } | null = null;

export async function loadIssuerTracking(now = Date.now()): Promise<IssuerLoad> {
  if (!cached || now - cached.at >= ISSUER_CACHE_MS) {
    const data = getIssuerTracking(sql(), now);
    cached = { at: now, data };
    data.catch(() => {
      if (cached?.data === data) cached = null;
    });
  }
  try {
    return { status: "ok", ...(await cached.data) };
  } catch {
    return { status: "error" };
  }
}
