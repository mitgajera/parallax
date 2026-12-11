import { handleCompare } from "@/lib/trade/compare-server";

export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  return handleCompare(request);
}
