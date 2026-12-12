"use client";

import { PrivyProvider, usePrivy, type PrivyClientConfig } from "@privy-io/react-auth";
import { toSolanaWalletConnectors, useExportWallet, useStandardWallets } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { getWallets } from "@wallet-standard/app";
import { useEffect } from "react";
import { PRIVY_APP_ID, setPrivyBridge } from "./privy-store";

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

const CONFIG: PrivyClientConfig = {
  loginMethods: ["email", "google", "wallet"],
  appearance: { theme: "dark", walletChainType: "solana-only", showWalletLoginFirst: false },
  embeddedWallets: {
    ethereum: { createOnLogin: "off" },
    solana: { createOnLogin: "users-without-wallets" },
  },
  externalWallets: { solana: { connectors: toSolanaWalletConnectors({ shouldAutoConnect: false }) }, walletConnect: { enabled: false } },
  solana: {
    rpcs: {
      "solana:mainnet": {
        rpc: createSolanaRpc(RPC_URL),
        rpcSubscriptions: createSolanaRpcSubscriptions(RPC_URL.replace(/^http/, "ws")),
      },
    },
  },
};

function Bridge() {
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useStandardWallets();
  const { exportWallet } = useExportWallet();
  const embedded = wallets.find((w) => "privy:" in w.features);
  const accounts = embedded?.accounts.length ?? 0;
  const walletReady = Boolean(embedded && authenticated && accounts > 0);

  useEffect(() => {
    if (!embedded || !walletReady) return;
    return getWallets().register(embedded);
  }, [embedded, walletReady]);

  const userId = user?.id ?? null;
  const email = user?.email?.address ?? user?.google?.email ?? null;
  const method = user?.email ? "email" : user?.google ? "google" : null;
  const linked = user?.wallet ?? null;
  const external = linked && linked.walletClientType !== "privy" ? linked.walletClientType ?? null : null;
  const walletName = external ?? (walletReady && embedded ? embedded.name : null);

  useEffect(() => {
    setPrivyBridge({ ready, authenticated, userId, email, method, walletReady, walletName, embedded: !external, login: () => login(), logout, getAccessToken, exportWallet: (address: string) => void exportWallet({ address }).catch(() => {}) });
  }, [ready, authenticated, userId, email, method, walletReady, walletName, external, login, logout, getAccessToken, exportWallet]);

  useEffect(() => () => setPrivyBridge(null), []);

  return null;
}

export default function PrivyBridgeProvider() {
  return (
    <PrivyProvider appId={PRIVY_APP_ID} config={CONFIG}>
      <Bridge />
    </PrivyProvider>
  );
}
