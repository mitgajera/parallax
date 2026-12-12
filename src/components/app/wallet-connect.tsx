"use client";

import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { PRIVY_WALLET_NAME, usePrivyBridge } from "@/components/wallet/privy-store";
import "@/components/wallet/wallet-connect.css";
import { shortMint } from "@/lib/format";
import { Icon } from "./icons";
import { openWallet, setWalletModalOpen, useWalletModalOpen, walletReturn } from "./stores";
import { toast } from "./toast";

const INSTALL = [
  ["Phantom", "https://phantom.com", "phantom.com"],
  ["Solflare", "https://www.solflare.com", "www.solflare.com"],
  ["Backpack", "https://backpack.app", "backpack.app"],
] as const;

const PRIVY_NAME = PRIVY_WALLET_NAME as WalletName;

const noop = () => () => {};

export function WalletConnect() {
  const host = useSyncExternalStore(noop, () => document.querySelector<HTMLElement>(".pp"), () => null);
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect } = useWallet();
  const privy = usePrivyBridge();
  const open = useWalletModalOpen();
  const setOpen = setWalletModalOpen;
  const requested = useRef(false);
  const privyPending = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const ready = wallets.filter(
    (w) => w.adapter.name !== PRIVY_NAME && (w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable),
  );
  const privyAdapter = privy?.walletReady ? wallets.find((w) => w.adapter.name === PRIVY_NAME) : undefined;

  useEffect(() => {
    if (!requested.current || !wallet || connected || connecting) return;
    requested.current = false;
    connect()
      .then(() => setWalletModalOpen(false))
      .catch(() => toast("Connection cancelled"));
  }, [wallet, connected, connecting, connect]);

  useEffect(() => {
    if (!privyPending.current || !privyAdapter || connecting) return;
    privyPending.current = false;
    if (wallet?.adapter.name === PRIVY_NAME) {
      if (!connected) connect().then(() => setWalletModalOpen(false)).catch(() => toast("Connection cancelled"));
    } else {
      requested.current = true;
      select(PRIVY_NAME);
    }
  }, [privyAdapter, wallet, connected, connecting, connect, select]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("button, a")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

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

  function continueWithEmail() {
    if (!privy) return;
    privyPending.current = true;
    if (privy.walletReady && privyAdapter) {
      privyPending.current = false;
      requested.current = true;
      if (wallet?.adapter.name === PRIVY_NAME) {
        requested.current = false;
        connect().then(() => setOpen(false)).catch(() => toast("Connection cancelled"));
      } else select(PRIVY_NAME);
    } else if (!privy.authenticated) {
      setOpen(false);
      privy.login();
    }
  }

  function copyAddress(value: string) {
    navigator.clipboard?.writeText(value).then(
      () => setCopied(true),
      () => toast("Could not copy"),
    );
  }

  const address = publicKey?.toBase58();
  const isPrivy = wallet?.adapter.name === PRIVY_NAME;
  const emailBusy = connecting && isPrivy;

  return (
    <>
      <button type="button" className="wallet" onClick={openWallet} aria-haspopup="dialog" aria-busy={connecting}>
        <Icon name="wallet" />
        {connecting ? "Connecting" : connected && address ? shortMint(address) : "Connect wallet"}
      </button>
      {host && createPortal(
      <div className={`wm${open ? " on" : ""}`} onClick={(e) => e.target === e.currentTarget && close()} onKeyDown={onKey} inert={!open}>
        <div ref={box} className="wm-box" role="dialog" aria-modal="true" aria-labelledby="wm-title">
          <div className="wm-h">
            <b id="wm-title">{connected ? "Your wallet" : "Connect a wallet"}</b>
            <button type="button" className="x" aria-label="Close" onClick={close}>
              <Icon name="close" />
            </button>
          </div>
          {connected && address ? (
            <div className="wm-acct">
              <div className="wm-id">
                {wallet && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={wallet.adapter.icon} alt="" width={32} height={32} />
                )}
                <div className="wm-id-t">
                  <b>{isPrivy ? privy?.email || "Email wallet" : wallet?.adapter.name}</b>
                  <span title={address} aria-label={`Address ${address}`}>{shortMint(address)}</span>
                </div>
                <button
                  type="button"
                  className={`wm-copy${copied ? " ok" : ""}`}
                  aria-label={copied ? "Address copied" : `Copy address ${address}`}
                  title={address}
                  onClick={() => copyAddress(address)}
                >
                  <Icon name={copied ? "check" : "copy"} />
                </button>
              </div>
              <div className="wm-act">
                <Link href="/holdings" onClick={() => setOpen(false)}>
                  <Icon name="holdings" />
                  Holdings
                </Link>
                <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer" aria-label="View on Solscan (opens in a new tab)">
                  <Icon name="external" />
                  Solscan
                </a>
                <button
                  type="button"
                  className="wm-out"
                  onClick={() => {
                    const logout = isPrivy ? privy?.logout : undefined;
                    disconnect()
                      .catch(() => {})
                      .finally(() => logout?.().catch(() => {}));
                    close();
                  }}
                >
                  <Icon name="logout" />
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <>
              {privy && (
                <div className="wm-l wm-mail">
                  <button
                    type="button"
                    className={`wm-w${emailBusy ? " busy" : ""}`}
                    style={{ "--i": 0 } as CSSProperties}
                    disabled={!privy.ready}
                    onClick={continueWithEmail}
                  >
                    <i className="wm-ico" aria-hidden>
                      <Icon name="mail" />
                    </i>
                    <span>Continue with email</span>
                    <em>{emailBusy ? "Opening" : privy.authenticated ? "Signed in" : "No wallet needed"}</em>
                  </button>
                </div>
              )}
              {privy && <p className="wm-or">{ready.length ? "Or use a wallet" : "Or install a wallet"}</p>}
              {ready.length ? (
                <div className="wm-l">
                  {ready.map((w, i) => (
                    <button
                      key={w.adapter.name}
                      type="button"
                      className={`wm-w${connecting && wallet?.adapter.name === w.adapter.name ? " busy" : ""}`}
                      style={{ "--i": privy ? i + 1 : i } as CSSProperties}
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
            <li>{privy ? "Email login creates a wallet only you control." : "No account, no email, no sign-up."}</li>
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
