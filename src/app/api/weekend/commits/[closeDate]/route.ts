import { sql } from "@/lib/db/client";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 30;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface CommitRecord {
  payload: string;
  sha256: string;
  status: string;
  signature: string | null;
}

export async function GET(request: Request, context: { params: Promise<{ closeDate: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429 });
  const { closeDate } = await context.params;
  if (!DATE_PATTERN.test(closeDate)) return Response.json({ error: "Use a date like 2026-12-11" }, { status: 400 });

  let record: CommitRecord | undefined;
  try {
    [record] = await sql()<CommitRecord[]>`SELECT payload, sha256, status, signature FROM weekend_commits WHERE close_date = ${closeDate}`;
  } catch {
    return Response.json({ error: "Commit store unavailable" }, { status: 503 });
  }
  if (!record) return Response.json({ error: "No forecast committed for that weekend" }, { status: 404 });

  return new Response(record.payload, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": record.status === "confirmed" ? "public, max-age=300, s-maxage=86400" : "no-store",
      "x-content-sha256": record.sha256,
      "x-commit-status": record.status,
      ...(record.signature ? { "x-solana-signature": record.signature } : {}),
    },
  });
}
