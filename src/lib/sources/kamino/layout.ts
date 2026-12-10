import { PublicKey } from "@solana/web3.js";

export const KLEND_PROGRAM_ID = "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD";

export const RESERVE_SIZE = 8624;
export const OBLIGATION_SIZE = 3344;
export const LENDING_MARKET_SIZE = 4664;
export const LENDING_MARKET_OFFSET = 32;
export const OBLIGATION_HAS_DEBT_OFFSET = 2287;
export const OBLIGATION_SLICE_LENGTH = 2288;

const RESERVE = {
  liquidityMint: 128,
  totalAvailableAmount: 224,
  borrowedAmountSf: 232,
  marketPriceSf: 248,
  marketPriceLastUpdatedTs: 264,
  mintDecimals: 272,
  cumulativeBorrowRate: 296,
  accumulatedProtocolFeesSf: 344,
  accumulatedReferrerFeesSf: 360,
  pendingReferrerFeesSf: 376,
  collateralMintTotalSupply: 2592,
  status: 4856,
  loanToValuePct: 4872,
  liquidationThresholdPct: 4873,
  borrowFactorPct: 5008,
  tokenName: 5032,
} as const;

const OBLIGATION = {
  owner: 64,
  deposits: 96,
  depositStride: 136,
  depositCount: 8,
  borrows: 1208,
  borrowStride: 200,
  borrowCount: 5,
  elevationGroup: 2285,
} as const;

const MARKET = { elevationGroups: 200, groupStride: 72, groupCount: 32 } as const;

const SCALE = 2n ** 60n;
const DEFAULT_PUBKEY = "11111111111111111111111111111111";

function u64(data: Buffer, offset: number): bigint {
  return data.readBigUInt64LE(offset);
}

function u128(data: Buffer, offset: number): bigint {
  return data.readBigUInt64LE(offset) + (data.readBigUInt64LE(offset + 8) << 64n);
}

export function fromScaledFraction(value: bigint): number {
  const whole = value / SCALE;
  const fraction = value % SCALE;
  return Number(whole) + Number(fraction) / Number(SCALE);
}

function u256(data: Buffer, offset: number): bigint {
  let value = 0n;
  for (let limb = 3; limb >= 0; limb--) value = (value << 64n) + data.readBigUInt64LE(offset + limb * 8);
  return value;
}

function pubkey(data: Buffer, offset: number): string {
  return new PublicKey(data.subarray(offset, offset + 32)).toBase58();
}

function requireLength(data: Buffer, length: number, what: string): void {
  if (data.length < length) throw new Error(`${what} account is ${data.length} bytes, expected at least ${length}`);
}

export interface KaminoReserve {
  address: string;
  mint: string;
  name: string;
  decimals: number;
  priceUsd: number;
  priceUpdatedAt: number;
  liquidityPerCollateral: number;
  loanToValuePct: number;
  liquidationThresholdPct: number;
  borrowFactorPct: number;
  status: number;
  cumulativeBorrowRate: bigint;
}

export function decodeReserve(address: string, data: Buffer): KaminoReserve {
  requireLength(data, RESERVE_SIZE, "Reserve");
  const totalLiquidity =
    Number(u64(data, RESERVE.totalAvailableAmount)) +
    fromScaledFraction(u128(data, RESERVE.borrowedAmountSf)) -
    fromScaledFraction(u128(data, RESERVE.accumulatedProtocolFeesSf)) -
    fromScaledFraction(u128(data, RESERVE.accumulatedReferrerFeesSf)) -
    fromScaledFraction(u128(data, RESERVE.pendingReferrerFeesSf));
  const collateralSupply = Number(u64(data, RESERVE.collateralMintTotalSupply));
  return {
    address,
    mint: pubkey(data, RESERVE.liquidityMint),
    name: data.subarray(RESERVE.tokenName, RESERVE.tokenName + 32).toString("utf8").replace(/\0+$/, ""),
    decimals: Number(u64(data, RESERVE.mintDecimals)),
    priceUsd: fromScaledFraction(u128(data, RESERVE.marketPriceSf)),
    priceUpdatedAt: Number(u64(data, RESERVE.marketPriceLastUpdatedTs)) * 1000,
    liquidityPerCollateral: collateralSupply > 0 ? Math.max(totalLiquidity, 0) / collateralSupply : 0,
    loanToValuePct: data[RESERVE.loanToValuePct],
    liquidationThresholdPct: data[RESERVE.liquidationThresholdPct],
    borrowFactorPct: Number(u64(data, RESERVE.borrowFactorPct)),
    status: data[RESERVE.status],
    cumulativeBorrowRate: u256(data, RESERVE.cumulativeBorrowRate),
  };
}

export interface ObligationDeposit {
  reserve: string;
  collateralAmount: bigint;
}

export interface ObligationBorrow {
  reserve: string;
  borrowedAmount: number;
  cumulativeBorrowRate: bigint;
}

export interface KaminoObligation {
  address: string;
  owner: string;
  elevationGroup: number;
  deposits: ObligationDeposit[];
  borrows: ObligationBorrow[];
}

export function decodeObligation(address: string, data: Buffer): KaminoObligation {
  requireLength(data, OBLIGATION_SLICE_LENGTH, "Obligation");
  const deposits: ObligationDeposit[] = [];
  for (let i = 0; i < OBLIGATION.depositCount; i++) {
    const offset = OBLIGATION.deposits + i * OBLIGATION.depositStride;
    const reserve = pubkey(data, offset);
    const collateralAmount = u64(data, offset + 32);
    if (reserve !== DEFAULT_PUBKEY && collateralAmount > 0n) deposits.push({ reserve, collateralAmount });
  }
  const borrows: ObligationBorrow[] = [];
  for (let i = 0; i < OBLIGATION.borrowCount; i++) {
    const offset = OBLIGATION.borrows + i * OBLIGATION.borrowStride;
    const reserve = pubkey(data, offset);
    const borrowedAmount = fromScaledFraction(u128(data, offset + 88));
    if (reserve !== DEFAULT_PUBKEY && borrowedAmount > 0) borrows.push({ reserve, borrowedAmount, cumulativeBorrowRate: u256(data, offset + 32) });
  }
  return { address, owner: pubkey(data, OBLIGATION.owner), elevationGroup: data[OBLIGATION.elevationGroup], deposits, borrows };
}

export interface ElevationGroup {
  id: number;
  liquidationThresholdPct: number;
}

export function decodeElevationGroups(data: Buffer): Map<number, ElevationGroup> {
  requireLength(data, LENDING_MARKET_SIZE, "LendingMarket");
  const groups = new Map<number, ElevationGroup>();
  for (let i = 0; i < MARKET.groupCount; i++) {
    const offset = MARKET.elevationGroups + i * MARKET.groupStride;
    const id = data[offset + 2];
    if (id > 0) groups.set(id, { id, liquidationThresholdPct: data[offset + 4] });
  }
  return groups;
}
