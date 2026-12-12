"use client";

import type { Adapter } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { PRIVY_APP_ID } from "./privy-store";
import "./wallet-modal.css";

const RPC_ENDPOINT = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

// Wallet Standard wallets (Phantom, Solflare, Backpack and others) register themselves.
const WALLETS: Adapter[] = [];

// Loaded only when an app id is set; it registers the Privy embedded wallet as a Wallet Standard wallet.
const PrivyBridge = PRIVY_APP_ID ? dynamic(() => import("./privy-bridge"), { ssr: false }) : null;

function ignoreWalletError() {}

export function WalletProviders({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={RPC_ENDPOINT}>
      <WalletProvider wallets={WALLETS} autoConnect={false} onError={ignoreWalletError}>
        <WalletModalProvider>{children}</WalletModalProvider>
        {PrivyBridge && <PrivyBridge />}
      </WalletProvider>
    </ConnectionProvider>
  );
}
