import { RollingNumber } from "@/components/rolling-number";
import { formatUsd } from "@/lib/format";
import type { QuoteResponse, TradeLeg } from "@/lib/trade/types";
import { cn } from "@/lib/utils";
import { formatBps, legValue, referenceComparison, type ReferenceComparison } from "./receipt";
import { formatCountdown, formatTokenAmount } from "./ticket-model";

const TONE_CLASS: Record<ReferenceComparison["tone"], string> = {
  premium: "text-premium",
  discount: "text-discount",
  drift: "text-drift",
  none: "text-muted-foreground",
};

function Leg({ label, leg, minimum }: { label: string; leg: TradeLeg; minimum?: TradeLeg | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex flex-col">
        <span className="num text-lg font-medium">
          {formatTokenAmount(leg.amountUi, leg.decimals)} <span className="text-sm text-muted-foreground">{leg.symbol}</span>
        </span>
        <span className="num text-xs text-muted-foreground">≈ {formatUsd(leg.usd)}</span>
        {minimum && <span className="num text-xs text-muted-foreground">at least {legValue(minimum)}</span>}
      </dd>
    </div>
  );
}

export function QuoteSummary({ quote, remainingMs }: { quote: QuoteResponse; remainingMs: number }) {
  const comparison = referenceComparison(quote);
  const expired = remainingMs <= 0;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
      <Leg label="You pay" leg={quote.input} />
      <Leg label="You receive (quoted)" leg={quote.output} minimum={quote.minOutput} />
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs text-muted-foreground">Price per share</dt>
        <dd className="flex flex-col">
          <span className="num"><RollingNumber value={formatUsd(quote.effectivePricePerShareUsd)} /></span>
          <span className={cn("num text-xs", TONE_CLASS[comparison.tone])}>{comparison.text}</span>
        </dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs text-muted-foreground">Real price</dt>
        <dd className="num">{quote.referencePrice === null ? "n/a" : formatUsd(quote.referencePrice)}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs text-muted-foreground">Fee and router</dt>
        <dd className="num text-sm">
          {formatBps(quote.feeBps)} bps · {quote.router || "n/a"}
        </dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs text-muted-foreground">Quote expires</dt>
        <dd className={cn("num text-sm", expired && "text-muted-foreground")}>{expired ? "Expired" : `in ${formatCountdown(remainingMs)}`}</dd>
      </div>
    </dl>
  );
}
