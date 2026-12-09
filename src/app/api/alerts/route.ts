import { handleCreateAlert } from "@/lib/alerts/server";

export async function POST(request: Request): Promise<Response> {
  return handleCreateAlert(request);
}
