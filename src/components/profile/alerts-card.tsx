"use client";

import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { fetchPersonalStatus, readManage, type Status, subscribeManage } from "@/components/alerts/personal-setup";
import { Card, SkelLines } from "./card";
import { useHydrated } from "./use-local";

type Lookup = { key: string; result: { ok: true; data: Status } | { ok: false; message: string } };

export function AlertsCard() {
  const hydrated = useHydrated();
  const manage = useSyncExternalStore(subscribeManage, readManage, () => null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = manage ? `${manage}:${attempt}` : null;

  useEffect(() => {
    if (!manage || !key) return;
    let live = true;
    void fetchPersonalStatus(manage).then((result) => {
      if (live) setLookup({ key, result });
    });
    return () => {
      live = false;
    };
  }, [manage, key]);

  const current = lookup && lookup.key === key ? lookup.result : null;

  let body: ReactNode = null;
  if (!hydrated || (manage && !current)) body = <SkelLines n={2} />;
  else if (!manage || (current?.ok && current.data.status === "none")) {
    body = (
      <Line state="off" title="Telegram not connected" detail="Get a message when a company you follow or hold trades away from its real price." />
    );
  } else if (current && !current.ok) {
    body = (
      <div className="pf-err" role="alert">
        <span>Couldn&apos;t check Telegram status. {current.message}</span>
        <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </button>
      </div>
    );
  } else if (current?.ok && current.data.status === "pending") {
    body = <Line state="wait" title="Telegram pending" detail="Waiting for you to tap Start in the Parallax bot." />;
  } else if (current?.ok && current.data.status === "linked") {
    const n = current.data.followed.length;
    body = (
      <Line
        state="on"
        title="Telegram connected"
        detail={
          <>
            Following <b className="mono">{n}</b> compan{n === 1 ? "y" : "ies"}
            {current.data.wallet ? " and a wallet" : ""}
          </>
        }
      />
    );
  }

  return (
    <Card title="Alerts" link={[manage ? "Manage" : "Set up", "/alerts"]}>
      {body}
    </Card>
  );
}

function Line({ state, title, detail }: { state: "on" | "off" | "wait"; title: string; detail: ReactNode }) {
  return (
    <div className="pf-line">
      <span className={`pf-status ${state}`}>
        <i aria-hidden />
        {title}
      </span>
      <p>{detail}</p>
    </div>
  );
}
