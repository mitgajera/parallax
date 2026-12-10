"use client";

import { Menu } from "@base-ui/react/menu";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Copy, ExternalLink, LogOut, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { shortMint } from "@/lib/format";
import { cn } from "@/lib/utils";

const TRIGGER_CLASS =
  "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60";

const ITEM_CLASS =
  "flex h-10 cursor-default items-center gap-2 rounded-md px-3 text-sm outline-none select-none data-[highlighted]:bg-muted data-[highlighted]:text-foreground";

export function WalletButton({ className, compact = false }: { className?: string; compact?: boolean }) {
  const label = compact ? "max-sm:sr-only" : undefined;
  const { publicKey, wallet, connected, connecting, disconnecting, connect, disconnect, select } = useWallet();
  const { visible, setVisible } = useWalletModal();
  const connectRequested = useRef(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!connectRequested.current || visible || !wallet || connected || connecting) return;
    connectRequested.current = false;
    connect().catch(() => {});
  }, [visible, wallet, connected, connecting, connect]);

  useEffect(() => {
    if (!visible && !wallet) connectRequested.current = false;
  }, [visible, wallet]);

  if (!connected || !publicKey) {
    const busy = connecting || disconnecting;
    return (
      <button
        type="button"
        className={cn(TRIGGER_CLASS, "border-primary bg-primary text-primary-foreground hover:bg-primary/85", className)}
        disabled={busy}
        aria-busy={busy}
        onClick={() => {
          connectRequested.current = true;
          select(null);
          setVisible(true);
        }}
      >
        <Wallet aria-hidden className="size-4" />
        <span className={label}>{connecting ? "Connecting" : "Connect"}</span>
      </button>
    );
  }

  const address = publicKey.toBase58();

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Menu.Root>
      <Menu.Trigger
        className={cn(TRIGGER_CLASS, "bg-card hover:bg-muted", className)}
        aria-label={`Wallet ${shortMint(address)}, ${wallet?.adapter.name ?? "connected"}. Open wallet menu`}
      >
        <span aria-hidden className="size-2 rounded-full bg-live" />
        <span className={cn("num text-xs", label)}>{shortMint(address)}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={8} className="z-50">
          <Menu.Popup className="min-w-52 rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-[0_16px_40px_rgb(0_0_0/0.14),0_0_0_1px_rgb(0_0_0/0.06)] outline-none">
            <p className="num px-3 pt-2 pb-1 text-xs text-muted-foreground">
              {wallet?.adapter.name ?? "Wallet"} · {shortMint(address)}
            </p>
            <Menu.Item className={ITEM_CLASS} closeOnClick={false} onClick={copyAddress}>
              <Copy aria-hidden className="size-4" />
              <span aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
            </Menu.Item>
            <Menu.LinkItem
              className={ITEM_CLASS}
              href={`https://solscan.io/account/${address}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink aria-hidden className="size-4" />
              View on Solscan
            </Menu.LinkItem>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Item className={ITEM_CLASS} onClick={() => void disconnect().catch(() => {})}>
              <LogOut aria-hidden className="size-4" />
              Disconnect
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
