"use client";

import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { type CSSProperties, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CONNECT_LABEL, usePrivyBridge } from "@/components/wallet/privy-store";
import "@/components/wallet/wallet-connect.css";
import { shortMint } from "@/lib/format";
import { useAccount } from "./account";
import { WalletAvatar } from "./avatar";
import { Icon } from "./icons";
import { openWallet, setWalletModalOpen, takeConnectIntent, useWalletModalOpen, walletReturn } from "./stores";
import { toast } from "./toast";

const INSTALL = [
  ["Phantom", "https://phantom.com", "phantom.com"],
  ["Solflare", "https://www.solflare.com", "www.solflare.com"],
  ["Backpack", "https://backpack.app", "backpack.app"],
] as const;

const noop = () => () => {};
let autoStopped = false;

export function useSignOut(): () => void {
  const { disconnect } = useWallet();
  const privy = usePrivyBridge();
  return useCallback(() => {
    autoStopped = true;
    takeConnectIntent();
    const logout = privy?.authenticated ? privy.logout : undefined;
    disconnect()
      .catch(() => {})
      .finally(() => logout?.().catch(() => {}));
    toast("Signed out");
  }, [disconnect, privy]);
}

export function WalletConnect() {
  const host = useSyncExternalStore(noop, () => document.querySelector<HTMLElement>(".pp"), () => null);
  const { wallets, wallet, publicKey, connected, connecting, select, connect } = useWallet();
  const privy = usePrivyBridge();
  const account = useAccount();
  const signOut = useSignOut();
  const open = useWalletModalOpen();
  const setOpen = setWalletModalOpen;
  const requested = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const ready = wallets.filter(
    (w) => (w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable),
  );
  const targetName = privy?.authenticated && privy.walletName ? privy.walletName.toLowerCase() : null;
  const privyAdapter = targetName ? wallets.find((w) => w.adapter.name.toLowerCase() === targetName) : undefined;

  useEffect(() => {
    if (!requested.current || !wallet || connected || connecting) return;
    requested.current = false;
    connect()
      .then(() => setWalletModalOpen(false))
      .catch(() => toast("Connection cancelled"));
  }, [wallet, connected, connecting, connect]);

  useEffect(() => {
    if (!privyAdapter || connected || connecting || autoStopped) return;
    if (wallet?.adapter.name === privyAdapter.adapter.name) {
      connect().then(() => setWalletModalOpen(false)).catch(() => {
        autoStopped = true;
      });
    } else select(privyAdapter.adapter.name);
  }, [privyAdapter, wallet, connected, connecting, connect, select]);

  useEffect(() => {
    if (!open || connected || !privy) return;
    setWalletModalOpen(false);
    if (!privy.ready) {
      toast("Sign-in is still loading, try again");
      return;
    }
    autoStopped = false;
    if (!privy.authenticated) privy.login();
    else if (privyAdapter) {
      if (wallet?.adapter.name === privyAdapter.adapter.name) connect().catch(() => toast("Connection cancelled"));
      else select(privyAdapter.adapter.name);
    } else toast("Wallet not available in this browser");
  }, [open, connected, privy, privyAdapter, wallet, connect, select]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("button, a")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const address = publicKey?.toBase58();
  useEffect(() => {
    if (connected && address && takeConnectIntent()) toast("Wallet connected");
  }, [connected, address]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  function close() {
    setOpen(false);
    walletReturn?.focus();
  }

  function onKey(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    } else if (event.key === "Tab" && box.current) {
      const items = [...box.current.querySelectorAll<HTMLElement>("button, a")];
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  function copyAddress(value: string) {
    navigator.clipboard?.writeText(value).then(
      () => setCopied(true),
      () => toast("Could not copy"),
    );
  }

  const isPrivy = account.embedded;

  return (
    <>
      <button
        type="button"
        className={`wallet${account.address ? " on" : ""}`}
        onClick={openWallet}
        aria-haspopup="dialog"
        aria-busy={connecting}
        aria-label={account.address ? `Wallet connected: ${shortMint(account.address)}. Open wallet` : undefined}
        title={account.address ? `Connected · ${account.address}` : undefined}
      >
        {account.address ? (
          <span className="wallet-av">
            <WalletAvatar seed={account.address} size={20} />
            <i className="cdot" aria-hidden />
          </span>
        ) : (
          <Icon name="wallet" />
        )}
        <span className="wallet-t">{connecting ? "Connecting" : account.address ? shortMint(account.address) : CONNECT_LABEL}</span>
      </button>
      {host && createPortal(
      <div className={`wm${open ? " on" : ""}`} onClick={(e) => e.target === e.currentTarget && close()} onKeyDown={onKey} inert={!open}>
        <div ref={box} className="wm-box" role="dialog" aria-modal="true" aria-labelledby="wm-title">
          <div className="wm-h">
            <b id="wm-title">{connected ? "Your wallet" : CONNECT_LABEL === "Sign in" ? "Sign in" : "Connect a wallet"}</b>
            <button type="button" className="x" aria-label="Close" onClick={close}>
              <Icon name="close" />
            </button>
          </div>
          {connected && address ? (
            <div className="wm-acct">
              <div className="wm-id">
                <span className="wm-av">
                  <WalletAvatar seed={address} size={44} />
                  {wallet && !isPrivy && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={wallet.adapter.icon} alt="" width={16} height={16} />
                  )}
                </span>
                <div className="wm-id-t">
                  <b>{account.name}</b>
                  <button
                    type="button"
                    className={`wm-addr${copied ? " ok" : ""}`}
                    aria-label={copied ? "Address copied" : `Copy address ${address}`}
                    title={address}
                    onClick={() => copyAddress(address)}
                  >
                    {shortMint(address)}
                    <Icon name={copied ? "check" : "copy"} />
                  </button>
                </div>
                <span className="wm-tag">
                  <i className="cdot" aria-hidden />
                  Connected
                </span>
              </div>
              <div className="wm-act">
                <Link href="/profile" onClick={() => setOpen(false)}>
                  <Icon name="user" />
                  Profile
                </Link>
                <Link href="/holdings" onClick={() => setOpen(false)}>
                  <Icon name="holdings" />
                  Holdings
                </Link>
                <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer" aria-label="View on Solscan (opens in a new tab)">
                  <Icon name="external" />
                  Solscan
                </a>
                {account.exportKey && (
                  <button type="button" onClick={account.exportKey}>
                    <Icon name="key" />
                    Export key
                  </button>
                )}
              </div>
              <button
                type="button"
                className="wm-out"
                onClick={() => {
                  signOut();
                  close();
                }}
              >
                <Icon name="logout" />
                {isPrivy ? "Sign out" : "Disconnect"}
              </button>
            </div>
          ) : privy ? null : (
            <>
              {ready.length ? (
                <div className="wm-l">
                  {ready.map((w, i) => (
                    <button
                      key={w.adapter.name}
                      type="button"
                      className={`wm-w${connecting && wallet?.adapter.name === w.adapter.name ? " busy" : ""}`}
                      style={{ "--i": i } as CSSProperties}
                      onClick={() => {
                        requested.current = true;
                        if (wallet?.adapter.name === w.adapter.name && !connected) {
                          requested.current = false;
                          connect().then(() => setOpen(false)).catch(() => toast("Connection cancelled"));
                        } else select(w.adapter.name);
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={w.adapter.icon} alt="" width={28} height={28} />
                      <span>{w.adapter.name}</span>
                      <em>{connecting && wallet?.adapter.name === w.adapter.name ? "Opening" : "Detected"}</em>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="wm-none">
                  {INSTALL.map(([name, href, domain]) => (
                    <a key={name} href={href} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`https://www.google.com/s2/favicons?domain=${domain}&sz=64`} alt="" width={22} height={22} />
                      Get {name}
                    </a>
                  ))}
                </div>
              )}
            </>
          )}
          <ul className="wm-f">
            <li>Parallax reads your address, never your keys.</li>
            <li>Every trade opens in your wallet for you to approve.</li>
            <li>{privy ? "Email wallets are yours: export the key any time." : "No account, no email, no sign-up."}</li>
          </ul>
          <Link className="wm-terms" href="/terms" onClick={() => setOpen(false)}>
            Terms and risks
          </Link>
        </div>
      </div>,
      host,
      )}
    </>
  );
}
