import { defaultHoldingsDeps, readWalletBalances } from "@/lib/holdings/server";
import { heldRwaIds } from "./personal";

export interface WalletReader {
  heldRwaIds(owner: string): Promise<string[]>;
}

export function defaultWalletReader(): WalletReader {
  return {
    async heldRwaIds(owner) {
      const deps = defaultHoldingsDeps();
      const { balances, complete } = await readWalletBalances(deps, owner);
      if (!complete) throw new Error("Wallet balances are incomplete");
      return heldRwaIds(balances, (mint) => deps.index.byMint.get(mint)?.asset.rwaId);
    },
  };
}
