import { handleConfirm } from "@/lib/alerts/personal-server";

export async function POST(request: Request): Promise<Response> {
  return handleConfirm(request);
}
