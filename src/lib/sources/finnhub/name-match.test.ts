import { describe, expect, it } from "vitest";
import { matchCompanyName, nameTokens } from "./name-match";

describe("nameTokens", () => {
  it("drops legal suffixes, share classes and punctuation", () => {
    expect(nameTokens("NVIDIA Corp")).toEqual(["nvidia"]);
    expect(nameTokens("Alphabet Inc. Class A")).toEqual(["alphabet"]);
    expect(nameTokens("Procter & Gamble Co")).toEqual(["procter", "gamble"]);
    expect(nameTokens("Amazon.com Inc")).toEqual(["amazon"]);
    expect(nameTokens("Nestlé S.A.")).toEqual(["nestle"]);
  });
});

describe("matchCompanyName", () => {
  it.each([
    ["Nvidia", "NVIDIA Corp"],
    ["Alphabet Class A", "Alphabet Inc"],
    ["Berkshire Hathaway", "Berkshire Hathaway Inc"],
    ["Procter & Gamble", "Procter & Gamble Co"],
    ["Meta Platforms", "Meta Platforms Inc"],
    ["JPMorgan Chase", "JPMorgan Chase & Co"],
    ["Coinbase", "Coinbase Global Inc"],
    ["Heico Corporation Class A", "HEICO Corp"],
    ["Exxon Mobil", "Exxon Mobil Corp"],
  ])("accepts %s as %s", (expected, actual) => {
    expect(matchCompanyName(expected, actual)).toBe("match");
  });

  it.each([
    ["SpaceX", "Spectral Capital Corp"],
    ["Circle Internet Group", "Crcl Holdings Inc"],
    ["Nvidia", "Novartis AG"],
    ["Apple", ""],
  ])("rejects %s as %s", (expected, actual) => {
    expect(matchCompanyName(expected, actual)).toBe("mismatch");
  });
});
