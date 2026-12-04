import { describe, expect, it } from "vitest";
import { isAuthorizedCron } from "./auth";

const SECRET = "s".repeat(40);

describe("isAuthorizedCron", () => {
  it("accepts the exact bearer secret", () => {
    expect(isAuthorizedCron(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("tolerates scheme case and surrounding whitespace, as HTTP allows", () => {
    expect(isAuthorizedCron(`bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isAuthorizedCron(`BEARER  ${SECRET}`, SECRET)).toBe(true);
    expect(isAuthorizedCron(` Bearer ${SECRET} \n`, SECRET)).toBe(true);
    expect(isAuthorizedCron(`Bearer ${SECRET}`, `${SECRET}\r\n`)).toBe(true);
  });

  it("rejects wrong, missing or malformed credentials", () => {
    expect(isAuthorizedCron(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(isAuthorizedCron(SECRET, SECRET)).toBe(false);
    expect(isAuthorizedCron(`Bearer ${SECRET.slice(1)}`, SECRET)).toBe(false);
    expect(isAuthorizedCron(`Bearer ${SECRET} extra`, SECRET)).toBe(false);
    expect(isAuthorizedCron(`Basic ${SECRET}`, SECRET)).toBe(false);
    expect(isAuthorizedCron("Bearer ", SECRET)).toBe(false);
    expect(isAuthorizedCron(null, SECRET)).toBe(false);
  });

  it("fails closed when the secret is unset or too short", () => {
    expect(isAuthorizedCron("Bearer anything", undefined)).toBe(false);
    expect(isAuthorizedCron("Bearer ", "")).toBe(false);
    expect(isAuthorizedCron("Bearer short", "short")).toBe(false);
  });
});
