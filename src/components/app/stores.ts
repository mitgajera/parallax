"use client";

import { withTerms } from "./terms-dialog";
import { useSyncExternalStore } from "react";

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const pricedAt = createStore<number | null>(null);
export const setPricedAt = pricedAt.set;
export function usePricedAt(): number | null {
  return useSyncExternalStore(pricedAt.subscribe, pricedAt.get, () => null);
}

export type PageKey = readonly [keys: string, label: string];
export const NO_KEYS: readonly PageKey[] = [];
const pageKeys = createStore<readonly PageKey[]>(NO_KEYS);
export const setPageKeys = pageKeys.set;
export function usePageKeys(): readonly PageKey[] {
  return useSyncExternalStore(pageKeys.subscribe, pageKeys.get, () => NO_KEYS);
}

const sideOpen = createStore(false);
export const setSideOpen = sideOpen.set;
export const toggleSide = () => sideOpen.set(!sideOpen.get());
export function useSideOpen(): boolean {
  return useSyncExternalStore(sideOpen.subscribe, sideOpen.get, () => false);
}

let now = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const clockListeners = new Set<() => void>();
function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      clockListeners.forEach((fn) => fn());
    }, 1000);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useNow(serverNow: number): number {
  return useSyncExternalStore(subscribeClock, () => now || serverNow, () => serverNow);
}

export type Theme = "dark" | "light";
const THEME_KEY = "pp-theme";
const themeListeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_KEY) applyTheme(readTheme(), false);
  };
  window.addEventListener("storage", onStorage);
  return () => {
    themeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function applyTheme(theme: Theme, persist: boolean) {
  const root = document.querySelector<HTMLElement>(".pp");
  if (root) {
    root.classList.add("theming");
    root.dataset.theme = theme;
  }
  document.documentElement.dataset.ppTheme = theme;
  if (root) {
    window.setTimeout(() => root.classList.remove("theming"), 400);
  }
  if (persist) {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }
  themeListeners.forEach((fn) => fn());
}

export const setTheme = (theme: Theme) => applyTheme(theme, true);
export const syncTheme = () => {
  const root = document.querySelector<HTMLElement>(".pp");
  if (root) root.dataset.theme = readTheme();
};
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, readTheme, () => "dark");
}


const walletModal = createStore(false);
export const setWalletModalOpen = walletModal.set;
export function openWallet() {
  const active = document.activeElement;
  withTerms(() => {
    walletReturn = active instanceof HTMLElement ? active : null;
    walletModal.set(true);
  });
}
export let walletReturn: HTMLElement | null = null;
export function useWalletModalOpen(): boolean {
  return useSyncExternalStore(walletModal.subscribe, walletModal.get, () => false);
}
