const NOISE = new Set([
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "co",
  "company",
  "companies",
  "ltd",
  "limited",
  "plc",
  "llc",
  "lp",
  "holdings",
  "holding",
  "group",
  "the",
  "sa",
  "nv",
  "ag",
  "se",
  "class",
  "a",
  "b",
  "c",
  "shares",
  "common",
  "stock",
  "ordinary",
  "adr",
  "ads",
  "xstock",
  "and",
  "of",
  "de",
  "trust",
  "etf",
  "fund",
]);

export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/\.com\b/g, "")
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 0 && !NOISE.has(token));
}

export type NameMatch = "match" | "mismatch";

export function matchCompanyName(expected: string, actual: string): NameMatch {
  const a = nameTokens(expected);
  const b = nameTokens(actual);
  if (a.length === 0 || b.length === 0) return "mismatch";
  if (a[0] === b[0]) return "match";
  const joinedA = a.join("");
  const joinedB = b.join("");
  if (joinedA.startsWith(joinedB) || joinedB.startsWith(joinedA)) return "match";
  const shared = a.filter((token) => token.length > 2 && b.includes(token)).length;
  return shared / Math.min(a.length, b.length) >= 0.5 ? "match" : "mismatch";
}
