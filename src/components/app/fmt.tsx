import { cn } from "@/lib/utils";
import { Tick } from "@/components/app/roll";

const fine = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

export const usd = (v: number | null | undefined) =>
  fine(v) ? `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2 })}` : "–";

export const compactUsd = (v: number | null | undefined) =>
  !fine(v) ? "–" : v < 1000 ? `$${Math.round(v)}` : `$${Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v)}`;

export const isUp = (v: number, digits = 2) => Math.round(v * 10 ** digits) >= 0;

export const pct = (v: number | null | undefined, digits = 2) => {
  if (!fine(v)) return "–";
  const r = Math.round(v * 10 ** digits) / 10 ** digits;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(digits)}%`;
};

export function dur(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days ? `${days}d ${hours}h` : `${hours}h ${minutes % 60}m`;
}

export const etTime = (ms: number, opts?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...opts }).format(ms);

export function GapPill({ gap, tradable, className, live = false }: { gap: number | null; tradable: boolean; className?: string; live?: boolean }) {
  if (!fine(gap)) return <span className={cn("gp na", className)}>–</span>;
  const up = isUp(gap);
  return (
    <span className={cn("gp", up ? "up" : "down", !tradable && "drift", className)}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      {live ? <Tick value={pct(gap)} num={Math.round(gap * 100)} /> : pct(gap)}
      <span className="sr">{tradable ? ", tradable" : ", drift while the market is closed"}</span>
    </span>
  );
}
