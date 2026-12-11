"use client";

import { RollingNumber } from "@/components/rolling-number";
import { Drawer } from "@base-ui/react/drawer";
import { ArrowRight, ArrowUpRight, Star, X } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { TokenLogo } from "@/components/token-logo";
import { formatCompactUsd, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import type { AssetGroup } from "./board-model";
import { GapReadout } from "./gap-readout";
import { GapSparkline } from "./gap-sparkline";

const DESKTOP = "(min-width: 768px)";

function useDesktop(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(DESKTOP);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  );
}

const ICON_BUTTON =
  "inline-flex size-10 items-center justify-center rounded-full text-muted-foreground transition-[color,background-color,transform] duration-150 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-90";
const EASE = "transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:duration-0 data-swiping:select-none";

interface QuickViewProps {
  group: AssetGroup | null;
  starred: boolean;
  onStar: () => void;
  onClose: () => void;
}

export function QuickView({ group, starred, onStar, onClose }: QuickViewProps) {
  const desktop = useDesktop();
  return (
    <Drawer.Root open={group !== null} onOpenChange={(open) => !open && onClose()} swipeDirection={desktop ? "right" : "down"}>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-50 bg-black opacity-[calc(0.25*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0" />
        <Drawer.Viewport className={cn("fixed inset-0 z-50 flex", desktop ? "items-stretch justify-end p-3" : "items-end")}>
          <Drawer.Popup
            className={cn(
              "flex flex-col overflow-y-auto overscroll-contain bg-card text-card-foreground shadow-[0_24px_64px_rgb(0_0_0/0.18),0_0_0_1px_rgb(0_0_0/0.06)] outline-none",
              EASE,
              desktop
                ? "h-full w-[26rem] max-w-[calc(100vw-1.5rem)] rounded-3xl [transform:translateX(var(--drawer-swipe-movement-x))] data-ending-style:[transform:translateX(calc(100%+1rem))] data-starting-style:[transform:translateX(calc(100%+1rem))]"
                : "max-h-[88dvh] w-full rounded-t-3xl pb-[env(safe-area-inset-bottom)] [transform:translateY(var(--drawer-swipe-movement-y))] data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)]",
            )}
          >
            {!desktop && <span aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border" />}
            {group && <QuickViewBody group={group} starred={starred} onStar={onStar} />}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function QuickViewBody({ group, starred, onStar }: { group: AssetGroup; starred: boolean; onStar: () => void }) {
  const { best, lead } = group;
  const view = verdictView(best);
  const tradable = group.tokens.filter((token) => verdictView(token).tradable);

  return (
    <Drawer.Content className="flex flex-col gap-6 p-5 sm:p-6">
      <header className="flex items-start gap-4">
        <TokenLogo src={group.image} ticker={group.ticker} size={52} className="pop" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Drawer.Title className="line-clamp-2 text-xl leading-tight font-semibold tracking-[-0.03em] text-balance">{group.assetName}</Drawer.Title>
          <Drawer.Description className="num text-xs text-muted-foreground">
            {group.ticker} · {group.tokens.length === 1 ? "1 token" : `${group.tokens.length} tokens`} · {formatCompactUsd(group.liquidityUsd)} liquidity
          </Drawer.Description>
        </div>
        <button
          type="button"
          onClick={onStar}
          aria-pressed={starred}
          aria-label={starred ? `Remove ${group.ticker} from watchlist` : `Add ${group.ticker} to watchlist`}
          className={cn(ICON_BUTTON, starred && "text-amber-500 hover:text-amber-600")}
        >
          <Star key={String(starred)} aria-hidden className={cn("size-4", starred && "pop fill-current")} />
        </button>
        <Drawer.Close aria-label="Close quick view" className={ICON_BUTTON}>
          <X aria-hidden className="size-4" />
        </Drawer.Close>
      </header>

      <section className="flex flex-col gap-4 rounded-2xl bg-raised p-4 shadow-[inset_0_0_0_1px_var(--border)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <p className="text-xs text-muted-foreground">Best gap · {best.issuerName}</p>
            <p className="text-sm text-pretty">{view.detail}</p>
          </div>
          <GapReadout gapPct={best.gapPct} view={view} size="lg" />
        </div>
        <dl className="num grid grid-cols-2 gap-3 border-t pt-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Real price{lead.referenceSymbol ? ` (${lead.referenceSymbol})` : ""}</dt>
            <dd>{lead.referencePrice === null ? "No reference" : formatUsd(lead.referencePrice)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Token price ({lead.tokenSymbol})</dt>
            <dd><RollingNumber value={formatUsd(lead.tokenPriceUsd)} /></dd>
          </div>
        </dl>
        <GapSparkline mint={best.mint} label={best.tokenSymbol} />
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">
          Every issuer
          <span className="ml-2 text-xs font-normal text-muted-foreground">{tradable.length > 0 ? `${tradable.length} tradable now` : "none tradable right now"}</span>
        </h3>
        <ul className="flex flex-col gap-1.5">
          {group.tokens.map((token, index) => (
            <li
              key={token.mint}
              className="rise-in flex items-center gap-3 rounded-xl px-3 py-2 shadow-[0_0_0_1px_var(--border)]"
              style={{ animationDelay: `${120 + index * 40}ms` }}
            >
              <TokenLogo src={token.image} ticker={token.tokenSymbol} size={28} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{token.issuerName}</span>
                <span className="num truncate text-xs text-muted-foreground">
                  {token.tokenSymbol} · {token.liquidityUsd === null ? "liquidity unknown" : formatCompactUsd(token.liquidityUsd)}
                </span>
              </span>
              <GapReadout gapPct={token.gapPct} view={verdictView(token)} />
              <Link
                href={`/trade/${encodeURIComponent(token.mint)}`}
                aria-label={`Trade ${token.tokenSymbol}`}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Link
        href={`/asset/${encodeURIComponent(group.rwaId)}`}
        className="group/open inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-[background-color,transform] outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98]"
      >
        Open full analysis
        <ArrowRight aria-hidden className="size-4 transition-transform group-hover/open:translate-x-0.5" />
      </Link>
    </Drawer.Content>
  );
}
