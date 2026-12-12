import { useSyncExternalStore } from "react";

export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";
export const CONNECT_LABEL = PRIVY_APP_ID ? "Sign in" : "Connect wallet";

export type PrivyBridge = {
  ready: boolean;
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  method: "email" | "google" | null;
  walletReady: boolean;
  walletName: string | null;
  embedded: boolean;
  login: () => void;
  logout: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  exportWallet?: (address: string) => void;
};

let state: PrivyBridge | null = null;
const listeners = new Set<() => void>();

export function setPrivyBridge(next: PrivyBridge | null) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function privyAccessToken(): Promise<string | null> {
  if (!state?.authenticated) return null;
  return state.getAccessToken().catch(() => null);
}

export function usePrivyBridge() {
  return useSyncExternalStore(subscribe, () => state, () => null);
}
