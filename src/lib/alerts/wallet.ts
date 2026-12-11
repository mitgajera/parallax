import { defaultHoldingsDeps } from "@/lib/holdings/server";
import { heldRwaIds } from "./personal";

export interface WalletReader {
  heldRwaIds(owner: string): Promise<string[]>;
}

export function defaultWalletReader(): WalletReader {
  return {
    async heldRwaIds(owner) {
      const { jupiter, index } = defaultHoldingsDeps();
      const balances = await jupiter.getHoldings(owner);
      return heldRwaIds([...balances.values()], (mint) => index.byMint.get(mint)?.asset.rwaId);
    },
  };
}
