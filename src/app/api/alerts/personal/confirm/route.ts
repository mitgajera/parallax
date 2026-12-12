import { defaultPersonalDeps, handleConfirm } from "@/lib/alerts/personal-server";
import { scheduleWalletSync } from "@/lib/alerts/wallet-sync-after";

export async function POST(request: Request): Promise<Response> {
  return handleConfirm(request, { ...defaultPersonalDeps(), walletsChanged: scheduleWalletSync });
}
