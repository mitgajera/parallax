import { handleHoldings } from "@/lib/holdings/server";

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  return handleHoldings(request);
}
