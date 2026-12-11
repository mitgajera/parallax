export const RESTRICTED_COUNTRIES: ReadonlySet<string> = new Set(["US", "CA", "GB", "AU", "CU", "IR", "KP", "SY", "RU", "BY"]);

export type Eligibility = { status: "allowed"; country: string | null } | { status: "restricted"; country: string };

export function eligibilityFromHeaders(headers: Pick<Headers, "get">): Eligibility {
  const raw = headers.get("x-vercel-ip-country");
  const country = raw && /^[A-Z]{2}$/.test(raw) ? raw : null;
  if (country && RESTRICTED_COUNTRIES.has(country)) return { status: "restricted", country };
  return { status: "allowed", country };
}
