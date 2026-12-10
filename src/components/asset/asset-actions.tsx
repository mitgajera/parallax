import { TokenLogo } from "@/components/token-logo";
import { imageForMint } from "@/lib/token-images";
import { ArrowRight, BellRing } from "lucide-react";
import Link from "next/link";
import { gapChipClass } from "@/components/board/gap-readout";
import { GapGlyph } from "@/components/gap-glyph";
import { formatCompactUsd, formatPct } from "@/lib/format";
import type { AssetTokenView } from "@/lib/queries/asset";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";

interface AssetActionsProps {
  tokens: AssetTokenView[];
  headlineMint: string | null;
  opensIn: string | null;
}

export function AssetActions({ tokens, headlineMint, opensIn }: AssetActionsProps) {
  const priced = tokens.filter((token) => token.latest !== null);
  const primary = priced.find((token) => token.mint === headlineMint) ?? priced[0] ?? null;
  const primaryVerdict = primary?.latest ? verdictView(primary.latest) : null;

  return (
    <aside aria-labelledby="actions-heading" className="panel flex flex-col gap-5 p-5 lg:sticky lg:top-20">
      <div className="flex flex-col gap-1">
        <h2 id="actions-heading" className="font-semibold tracking-[-0.02em]">
          Act on this gap
        </h2>
        <p className="text-xs text-muted-foreground">
          {primaryVerdict?.tradable
            ? "The market is open, so this gap is tradable. Review costs before you sign."
            : `Not tradable right now.${opensIn ? ` The market opens in ${opensIn}.` : ""} You can still review a quote or set an alert.`}
        </p>
      </div>

      {priced.length > 0 ? (
        <ul className="flex flex-col gap-1.5" aria-label="Tokens for this asset">
          {priced.map((token) => {
            const latest = token.latest!;
            const verdict = verdictView(latest);
            const gap = latest.gapPct;
            return (
              <li key={token.mint}>
                <Link
                  href={`/trade/${encodeURIComponent(token.mint)}`}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors duration-100 hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    token.mint === primary?.mint && "bg-raised shadow-[inset_0_0_0_1px_var(--border)]",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <TokenLogo src={imageForMint(token.mint)} ticker={token.symbol} size={28} />
                    <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{token.issuerName}</span>
                    <span className="num truncate text-xs text-muted-foreground">
                      {token.symbol} · {latest.liquidityUsd === null ? "liquidity unknown" : `${formatCompactUsd(latest.liquidityUsd)} liquidity`}
                    </span>
                    </span>
                  </span>
                  <span className={cn("num inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium", gapChipClass(gap, verdict))}>
                    {gap !== null && Math.abs(gap) >= 0.005 && <GapGlyph up={gap > 0} />}
                    {gap === null ? "n/a" : formatPct(gap)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl bg-raised px-3 py-4 text-sm text-muted-foreground">No priced token yet.</p>
      )}

      {primary && (
        <div className="flex flex-col gap-2">
          <Link
            href={`/trade/${encodeURIComponent(primary.mint)}`}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-[background-color,transform] duration-150 hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:scale-[0.98]"
          >
            Review trade for {primary.symbol}
            <ArrowRight aria-hidden className="size-4" />
          </Link>
          <Link
            href={`/alerts?mint=${encodeURIComponent(primary.mint)}`}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-muted px-5 text-sm font-medium transition-[background-color,transform] duration-150 hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.98]"
          >
            <BellRing aria-hidden className="size-4" />
            Alert me on Telegram
          </Link>
        </div>
      )}
      <p className="text-[11px] text-pretty text-muted-foreground">Quotes from Jupiter. You review and sign every transaction in your own wallet.</p>
    </aside>
  );
}
