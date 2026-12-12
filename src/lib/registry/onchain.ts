import { readCreations } from "@/lib/sources/helius/creation";
import { enumerateProgramRecords, listAssetsByAuthority, readTokenMetadata, type TokenMetadata } from "@/lib/sources/helius/discovery";
import { createHeliusRpc, type HeliusRpc, type HeliusRpcOptions, type HeliusRpcStats } from "@/lib/sources/helius/rpc";
import type { Creation } from "@/lib/sources/helius/creation";
import { SUPPLEMENT_ISSUERS, type Candidate, type SupplementIssuer } from "./supplement";

export interface RecordReport {
  issuerId: string;
  source: "program" | "metadata authority";
  records: number;
  complete: boolean;
  withSupply: number;
  withoutMetadata: number;
  withoutAffix: number;
  error?: string;
}

export interface IssuerRecords {
  candidates: Candidate[];
  reports: RecordReport[];
}

// Issuers also keep test, refunded and retired tokens under their keys. Only tokens named the way the issuer names its products
// are nominated, so those never reach placement.
function nominate(issuer: SupplementIssuer, assets: Iterable<TokenMetadata>, candidates: Candidate[]) {
  let withSupply = 0;
  let withoutMetadata = 0;
  let withoutAffix = 0;
  for (const meta of assets) {
    if (!meta.symbol || !meta.name) {
      withoutMetadata++;
      continue;
    }
    if (!issuer.nameAffix.test(meta.name)) {
      withoutAffix++;
      continue;
    }
    if (meta.supply === null || meta.supply <= 0n) continue;
    withSupply++;
    candidates.push({ mint: meta.mint, symbol: meta.symbol, name: meta.name, tags: [issuer.tag], isVerified: false, dev: null });
  }
  return { withSupply, withoutMetadata, withoutAffix };
}

// Nominates every mint an issuer's pinned issuance program recorded, and every token whose metadata names one of the issuer's
// pinned update authorities. Token metadata only supplies a symbol and name so the token can be placed on a company; whether a mint
// is authentic is decided later in planSupplement by program attestation or creator proof. Mints with no supply have nothing to
// trade and are skipped, like Backpack's own list skips stocks that cannot move onchain.
export async function listIssuerRecords(rpc: HeliusRpc, issuers: readonly SupplementIssuer[] = SUPPLEMENT_ISSUERS): Promise<IssuerRecords> {
  const candidates: Candidate[] = [];
  const reports: RecordReport[] = [];
  for (const issuer of issuers) {
    const failed = (source: RecordReport["source"], error: unknown) =>
      reports.push({ issuerId: issuer.issuerId, source, records: 0, complete: false, withSupply: 0, withoutMetadata: 0, withoutAffix: 0, error: error instanceof Error ? error.message : "failed" });
    if (issuer.mintProgram) {
      try {
        const { owner, discriminator, offset } = issuer.mintProgram;
        const enumeration = await enumerateProgramRecords(rpc, { program: owner, discriminator, offset });
        const metadata = await readTokenMetadata(rpc, [...new Set(enumeration.records.map((record) => record.mint))]);
        const counts = nominate(issuer, metadata.values(), candidates);
        const missing = enumeration.records.length - metadata.size;
        reports.push({ issuerId: issuer.issuerId, source: "program", records: enumeration.records.length, complete: enumeration.complete, ...counts, withoutMetadata: counts.withoutMetadata + missing });
      } catch (error) {
        failed("program", error);
      }
    }
    for (const authority of issuer.metadataAuthorities) {
      try {
        const listed = await listAssetsByAuthority(rpc, authority);
        const counts = nominate(issuer, listed.assets, candidates);
        reports.push({ issuerId: issuer.issuerId, source: "metadata authority", records: listed.assets.length, complete: listed.complete, ...counts });
      } catch (error) {
        failed("metadata authority", error);
      }
    }
  }
  return { candidates, reports };
}

export interface HeliusRegistrySources {
  issuerRecords: () => Promise<Candidate[]>;
  readCreations: (mints: string[]) => Promise<Map<string, Creation>>;
  reports: () => RecordReport[];
  stats: () => HeliusRpcStats;
}

export function heliusRegistrySources(options: HeliusRpcOptions): HeliusRegistrySources {
  const rpc = createHeliusRpc(options);
  let reports: RecordReport[] = [];
  return {
    issuerRecords: async () => {
      const listed = await listIssuerRecords(rpc);
      reports = listed.reports;
      return listed.candidates;
    },
    readCreations: (mints) => readCreations(rpc, mints),
    reports: () => reports,
    stats: () => rpc.stats(),
  };
}
