import { handleQuote } from "@/lib/trade/server";

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  return handleQuote(request);
}
