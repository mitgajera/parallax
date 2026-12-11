import { describe, expect, it } from "vitest";
import { eligibilityFromHeaders } from "./geo";

const headers = (country?: string) => new Headers(country ? { "x-vercel-ip-country": country } : {});

describe("eligibilityFromHeaders", () => {
  it("restricts listed countries", () => {
    expect(eligibilityFromHeaders(headers("US"))).toEqual({ status: "restricted", country: "US" });
    expect(eligibilityFromHeaders(headers("GB")).status).toBe("restricted");
  });

  it("allows other countries and requests without a country", () => {
    expect(eligibilityFromHeaders(headers("DE"))).toEqual({ status: "allowed", country: "DE" });
    expect(eligibilityFromHeaders(headers())).toEqual({ status: "allowed", country: null });
  });

  it("ignores malformed values", () => {
    expect(eligibilityFromHeaders(headers("us; drop"))).toEqual({ status: "allowed", country: null });
  });
});
