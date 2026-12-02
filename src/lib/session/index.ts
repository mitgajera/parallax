import type { AssetClass, MarketHoliday, SessionState } from "@/lib/domain/types";
import { commoditySession } from "./commodity";
import { usEquitySession } from "./us-equity";

export { commoditySession } from "./commodity";
export { usEquitySession } from "./us-equity";

export function sessionFor(assetClass: AssetClass, now: number, holidays: MarketHoliday[]): SessionState {
  switch (assetClass) {
    case "stock":
    case "etf":
      return usEquitySession(now, holidays);
    case "commodity":
      return commoditySession(now);
  }
}
