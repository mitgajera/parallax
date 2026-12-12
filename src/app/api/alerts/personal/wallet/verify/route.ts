import { defaultPersonalDeps, handleWalletVerify } from "@/lib/alerts/personal-server";
import { scheduleWalletSync } from "@/lib/alerts/wallet-sync-after";

export async function POST(request: Request): Promise<Response> {
  return handleWalletVerify(request, { ...defaultPersonalDeps(), walletsChanged: scheduleWalletSync });
}
