import { after } from "next/server";
import { sql } from "@/lib/db/client";
import { autoSyncConfig, createWalletSyncTrigger, type WalletSyncTrigger } from "./wallet-sync";

let trigger: WalletSyncTrigger | null | undefined;

function walletSyncTrigger(): WalletSyncTrigger | null {
  if (trigger === undefined) {
    const config = autoSyncConfig();
    trigger = config ? createWalletSyncTrigger(sql(), config) : null;
  }
  return trigger;
}

export function scheduleWalletSync(): void {
  const run = walletSyncTrigger();
  if (run) after(() => run());
}

export async function syncWalletsIfDirty(): Promise<void> {
  await walletSyncTrigger()?.();
}
