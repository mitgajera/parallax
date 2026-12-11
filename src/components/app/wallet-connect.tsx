"use client";

import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { type CSSProperties, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { shortMint } from "@/lib/format";
import { Icon } from "./icons";
import { openWallet, setWalletModalOpen, useWalletModalOpen, walletReturn } from "./stores";
import { toast } from "./toast";

const INSTALL = [
  ["Phantom", "https://phantom.com", "phantom.com"],
  ["Solflare", "https://www.solflare.com", "www.solflare.com"],
  ["Backpack", "https://backpack.app", "backpack.app"],
] as const;

const noop = () => () => {};

export function WalletConnect() {
  const host = useSyncExternalStore(noop, () => document.querySelector<HTMLElement>(".pp"), () => null);
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect } = useWallet();
  const open = useWalletModalOpen();
  const setOpen = setWalletModalOpen;
  const requested = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  const ready = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);

  useEffect(() => {
    if (!requested.current || !wallet || connected || connecting) return;
    requested.current = false;
    connect()
      .then(() => setOpen(false))
      .catch(() => toast("Connection cancelled"));
  }, [wallet, connected, connecting, connect]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("button, a")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);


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

  const address = publicKey?.toBase58();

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
              <code>{address}</code>
              <div className="row2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(address);
                    toast("Address copied");
                  }}
                >
                  Copy
                </button>
                <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer">
                  Solscan
                </a>
                <button
                  type="button"
                  onClick={() => {
                    disconnect().catch(() => {});
                    close();
                  }}
                >
                  Disconnect
                </button>
              </div>
            </div>
          ) : ready.length ? (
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
          <ul className="wm-f">
            <li>Parallax reads your address, never your keys.</li>
            <li>Every trade opens in your wallet for you to approve.</li>
            <li>No account, no email, no sign-up.</li>
          </ul>
        </div>
      </div>,
      host,
      )}
    </>
  );
}
