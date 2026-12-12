"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { usePageShortcuts } from "@/components/app/page-keys";
import type { AlertCompany } from "./parts";
import { PersonalSetup } from "./personal-setup";
import type { MarketInfo } from "./summary";
import { TokenAlert } from "./token-alert";

const COMMANDS: [string, string][] = [
  ["/list", "Your rule and follows"],
  ["/follow NVDA", "Follow a company"],
  ["/unfollow NVDA", "Stop following one"],
  ["/threshold 50", "Trigger in bps"],
  ["/quiet 22-7", "Quiet hours, ET or a time zone"],
  ["/digest off", "Stop the open digest"],
  ["/stop <id>", "Turn one token alert off"],
  ["/stop", "Delete everything"],
];

function Commands() {
  return (
    <details className="card cmdref">
      <summary>
        <b>Telegram commands</b>
        <svg className="caret" viewBox="0 0 16 16" aria-hidden>
          <path d="m4 6 4 4 4-4" />
        </svg>
      </summary>
      <dl className="cmds">
        {COMMANDS.map(([command, label]) => (
          <div key={command}>
            <dt>
              <code>{command}</code>
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function AlertsView({ companies, market, boardOk, asOf }: { companies: AlertCompany[]; market: MarketInfo | null; boardOk: boolean; asOf: number }) {
  const params = useSearchParams();
  const initial = useMemo(() => {
    const mint = params.get("mint");
    const company = mint ? companies.find((c) => c.tokens.some((t) => t.mint === mint)) : undefined;
    return company && mint ? { company, mint } : null;
  }, [companies, params]);
  const search = useRef<HTMLInputElement>(null);

  usePageShortcuts([["/", "Search a company"]]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || target?.closest?.("input, textarea, select, [role=dialog]") || event.metaKey || event.ctrlKey || event.altKey) return;
      if (!search.current) return;
      event.preventDefault();
      search.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="wrap">
      <PersonalSetup companies={companies} market={market} boardOk={boardOk} asOf={asOf} searchRef={search} side={<Commands />} />
      <TokenAlert companies={companies} initial={initial} initialSide={params.get("side") === "premium" ? "premium" : "discount"} />
    </div>
  );
}
