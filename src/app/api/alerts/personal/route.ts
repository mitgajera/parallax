import { handleCreateSetup, handleForget, handleSetupStatus } from "@/lib/alerts/personal-server";

export async function GET(request: Request): Promise<Response> {
  return handleSetupStatus(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleCreateSetup(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handleForget(request);
}
