"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { usePrivyBridge } from "@/components/wallet/privy-store";

export interface Account {
  address: string | null;
  connecting: boolean;
  embedded: boolean;
  name: string | null;
  method: string | null;
  walletIcon: string | null;
  exportKey: (() => void) | null;
}

export function useAccount(): Account {
  const { wallet, publicKey, connected, connecting } = useWallet();
  const privy = usePrivyBridge();
  const address = connected && publicKey ? publicKey.toBase58() : null;
  const adapter = wallet?.adapter.name ?? null;
  const embedded = Boolean(
    privy?.authenticated && privy.embedded && adapter && privy.walletName && adapter.toLowerCase() === privy.walletName.toLowerCase(),
  );
  const exportWallet = embedded && address ? privy?.exportWallet : undefined;
  return {
    address,
    connecting,
    embedded,
    name: embedded ? privy?.email || "Email wallet" : adapter,
    method: embedded ? (privy?.method === "google" ? "Google" : privy?.method === "email" ? "Email" : "Email wallet") : adapter,
    walletIcon: wallet?.adapter.icon ?? null,
    exportKey: exportWallet && address ? () => exportWallet(address) : null,
  };
}
