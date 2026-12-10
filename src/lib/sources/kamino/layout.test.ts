import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { NVDAX_RESERVE_ADDRESS, NVDAX_RESERVE_BASE64 } from "./nvdax-reserve.fixture";
import { decodeElevationGroups, decodeObligation, decodeReserve, fromScaledFraction, LENDING_MARKET_SIZE, OBLIGATION_SLICE_LENGTH, RESERVE_SIZE } from "./layout";

const SCALE = 2n ** 60n;

function writeU128(buffer: Buffer, offset: number, value: bigint) {
  buffer.writeBigUInt64LE(value & (2n ** 64n - 1n), offset);
  buffer.writeBigUInt64LE(value >> 64n, offset + 8);
}

function scaled(value: number): bigint {
  return BigInt(Math.round(value * 1e6)) * SCALE / 1_000_000n;
}

describe("fromScaledFraction", () => {
  it("decodes whole and fractional parts", () => {
    expect(fromScaledFraction(5n * SCALE)).toBe(5);
    expect(fromScaledFraction(SCALE / 4n)).toBe(0.25);
    expect(fromScaledFraction(123456789n * SCALE + SCALE / 2n)).toBe(123456789.5);
  });
});

describe("decodeReserve", () => {
  it("reads price, decimals, thresholds and the collateral exchange rate", () => {
    const data = Buffer.alloc(RESERVE_SIZE);
    const mint = Keypair.generate().publicKey;
    mint.toBuffer().copy(data, 128);
    data.writeBigUInt64LE(900_000_000n, 224);
    writeU128(data, 232, 100_000_000n * SCALE);
    writeU128(data, 248, scaled(133.25));
    data.writeBigUInt64LE(1_765_000_000n, 264);
    data.writeBigUInt64LE(8n, 272);
    writeU128(data, 344, 0n);
    data.writeBigUInt64LE(500_000_000n, 2592);
    data[4872] = 55;
    data[4873] = 65;
    data.writeBigUInt64LE(225n, 5008);
    Buffer.from("NVDAx").copy(data, 5032);

    const reserve = decodeReserve("R1", data);
    expect(reserve.mint).toBe(mint.toBase58());
    expect(reserve.name).toBe("NVDAx");
    expect(reserve.decimals).toBe(8);
    expect(reserve.priceUsd).toBeCloseTo(133.25, 5);
    expect(reserve.priceUpdatedAt).toBe(1_765_000_000_000);
    expect(reserve.liquidityPerCollateral).toBeCloseTo(2, 10);
    expect(reserve.loanToValuePct).toBe(55);
    expect(reserve.liquidationThresholdPct).toBe(65);
    expect(reserve.borrowFactorPct).toBe(225);
  });

  it("decodes a real mainnet NVDAx reserve to its known mint, name and terms", () => {
    const reserve = decodeReserve(NVDAX_RESERVE_ADDRESS, Buffer.from(NVDAX_RESERVE_BASE64, "base64"));
    expect(reserve.mint).toBe("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh");
    expect(reserve.name).toBe("NVDAx");
    expect(reserve.decimals).toBe(8);
    expect(reserve.loanToValuePct).toBe(55);
    expect(reserve.liquidationThresholdPct).toBe(65);
    expect(reserve.borrowFactorPct).toBe(225);
    expect(reserve.priceUsd).toBeGreaterThan(50);
    expect(reserve.priceUsd).toBeLessThan(500);
    expect(reserve.liquidityPerCollateral).toBeGreaterThanOrEqual(1);
    expect(reserve.liquidityPerCollateral).toBeLessThan(1.5);
    expect(reserve.cumulativeBorrowRate >= 2n ** 60n).toBe(true);
  });

  it("rejects a short account", () => {
    expect(() => decodeReserve("R1", Buffer.alloc(100))).toThrow(/expected at least/);
  });
});

describe("decodeObligation", () => {
  it("reads non-empty deposits and borrows and skips default slots", () => {
    const data = Buffer.alloc(OBLIGATION_SLICE_LENGTH);
    const owner = Keypair.generate().publicKey;
    const depositReserve = Keypair.generate().publicKey;
    const borrowReserve = Keypair.generate().publicKey;
    owner.toBuffer().copy(data, 64);
    depositReserve.toBuffer().copy(data, 96 + 136);
    data.writeBigUInt64LE(42_000n, 96 + 136 + 32);
    borrowReserve.toBuffer().copy(data, 1208 + 200 * 2);
    writeU128(data, 1208 + 200 * 2 + 88, scaled(1500.5));
    writeU128(data, 1208 + 200 * 2 + 32, 3n * 2n ** 60n + 7n);
    data[2285] = 3;

    const obligation = decodeObligation("O1", data);
    expect(obligation.owner).toBe(owner.toBase58());
    expect(obligation.elevationGroup).toBe(3);
    expect(obligation.deposits).toEqual([{ reserve: depositReserve.toBase58(), collateralAmount: 42_000n }]);
    expect(obligation.borrows).toHaveLength(1);
    expect(obligation.borrows[0].reserve).toBe(borrowReserve.toBase58());
    expect(obligation.borrows[0].borrowedAmount).toBeCloseTo(1500.5, 5);
    expect(obligation.borrows[0].cumulativeBorrowRate).toBe(3n * 2n ** 60n + 7n);
  });

  it("skips a deposit slot with zero collateral", () => {
    const data = Buffer.alloc(OBLIGATION_SLICE_LENGTH);
    Keypair.generate().publicKey.toBuffer().copy(data, 96);
    expect(decodeObligation("O1", data).deposits).toEqual([]);
  });
});

describe("decodeElevationGroups", () => {
  it("reads groups with a non-zero id", () => {
    const data = Buffer.alloc(LENDING_MARKET_SIZE);
    data[200 + 72 * 4 + 2] = 5;
    data[200 + 72 * 4 + 4] = 92;
    const groups = decodeElevationGroups(data);
    expect([...groups.values()]).toEqual([{ id: 5, liquidationThresholdPct: 92 }]);
  });
});
