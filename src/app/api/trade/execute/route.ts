import { handleExecute } from "@/lib/trade/server";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleExecute(request);
}
