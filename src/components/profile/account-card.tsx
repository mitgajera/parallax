"use client";

import { CONNECT_LABEL } from "@/components/wallet/privy-store";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/app/account";
import { WalletAvatar } from "@/components/app/avatar";
import { Icon } from "@/components/app/icons";
import { openWallet } from "@/components/app/stores";
import { toast } from "@/components/app/toast";
import { useSignOut } from "@/components/app/wallet-connect";
import { useHydrated } from "./use-local";

function StatusPill({ state }: { state: "on" | "off" | "busy" }) {
  return (
    <span className={`pf-status ${state}`} role="status">
      <i aria-hidden />
      {state === "on" ? "Connected · Solana mainnet" : state === "busy" ? "Connecting" : "Not connected"}
    </span>
  );
}

export function AccountCard() {
  const account = useAccount();
  const signOut = useSignOut();
  const hydrated = useHydrated();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const { address } = account;

  if (!address) {
    return (
      <section className="pf-acct off" aria-labelledby="pf-acct-h">
        <div className="pf-id">
          <span className="pf-av none" aria-hidden>
            <Icon name="user" />
          </span>
          <div className="pf-id-t">
            <h2 id="pf-acct-h">{account.connecting ? "Connecting your wallet" : "Not signed in"}</h2>
            {hydrated && <StatusPill state={account.connecting ? "busy" : "off"} />}
          </div>
        </div>
        <p className="pf-why">
          Sign in or connect a wallet to see your positions here, trade live from your own wallet and link alerts to what you hold. Parallax reads your address, never your keys.
        </p>
        <div className="pf-btns">
          <button type="button" className="btn pri" onClick={openWallet} disabled={account.connecting} aria-busy={account.connecting}>
            <Icon name="wallet" />
            {account.connecting ? "Connecting" : CONNECT_LABEL}
          </button>
        </div>
      </section>
    );
  }

  const copy = () =>
    navigator.clipboard?.writeText(address).then(
      () => setCopied(true),
      () => toast("Could not copy"),
    );

  return (
    <section className="pf-acct" aria-labelledby="pf-acct-h">
      <div className="pf-id">
        <span className="pf-av">
          <WalletAvatar seed={address} size={64} />
          {account.walletIcon && !account.embedded && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={account.walletIcon} alt="" width={22} height={22} />
          )}
        </span>
        <div className="pf-id-t">
          <h2 id="pf-acct-h">{account.name}</h2>
          <StatusPill state="on" />
        </div>
      </div>
      <dl className="pf-facts">
        <div>
          <dt>Signed in with</dt>
          <dd>{account.method ?? "Not available"}</dd>
        </div>
        <div>
          <dt>Wallet</dt>
          <dd>{account.embedded ? "Email wallet, keys exportable" : account.name}</dd>
        </div>
        <div className="pf-addr">
          <dt>Address</dt>
          <dd>
            <code className="mono">{address}</code>
            <button type="button" className={`pf-copy${copied ? " ok" : ""}`} onClick={copy} aria-label={copied ? "Address copied" : "Copy address"}>
              <Icon name={copied ? "check" : "copy"} />
            </button>
          </dd>
        </div>
      </dl>
      <div className="pf-btns">
        <a className="btn" href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer" aria-label="View on Solscan (opens in a new tab)">
          <Icon name="external" />
          Solscan
        </a>
        {account.exportKey && (
          <button type="button" className="btn" onClick={account.exportKey}>
            <Icon name="key" />
            Export key
          </button>
        )}
        <button type="button" className="btn out" onClick={signOut}>
          <Icon name="logout" />
          {account.embedded ? "Sign out" : "Disconnect"}
        </button>
      </div>
    </section>
  );
}
