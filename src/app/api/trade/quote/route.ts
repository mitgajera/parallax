import { handleQuote } from "@/lib/trade/server";

export async function POST(request: Request): Promise<Response> {
  return handleQuote(request);
}
