import { base64url, createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { describe, expect, it } from "vitest";
import { bearerToken, createPrivyVerifier, isPrivyUserId } from "./privy";

const APP_ID = "testprivyapp0000000000001";
const USER = "did:privy:cm3abc0000000000000000001";
const keys = await generateKeyPair("ES256");
const other = await generateKeyPair("ES256");
const verify = createPrivyVerifier(APP_ID, keys.publicKey);

function sign(
  claims: { sub?: string | null; aud?: string; iss?: string; exp?: number | null } = {},
  key: CryptoKey = keys.privateKey,
  alg = "ES256",
): Promise<string> {
  const jwt = new SignJWT({}).setProtectedHeader({ alg }).setIssuer(claims.iss ?? "privy.io").setAudience(claims.aud ?? APP_ID).setIssuedAt();
  if (claims.sub !== null) jwt.setSubject(claims.sub ?? USER);
  if (claims.exp !== null) jwt.setExpirationTime(claims.exp ?? "1h");
  return jwt.sign(key);
}

function unsigned(payload: object, header: object = { alg: "none", typ: "JWT" }): string {
  const encode = (value: object) => base64url.encode(JSON.stringify(value));
  return `${encode(header)}.${encode(payload)}.`;
}

describe("privy access token verification", () => {
  it("returns the Privy user id of a valid ES256 token", async () => {
    expect(await verify(await sign())).toBe(USER);
  });

  it("resolves keys from a JWKS by kid", async () => {
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "ES256" };
    const viaJwks = createPrivyVerifier(APP_ID, createLocalJWKSet({ keys: [jwk] }));
    const token = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "k1" }).setIssuer("privy.io").setAudience(APP_ID).setSubject(USER).setExpirationTime("1h").sign(keys.privateKey);
    expect(await viaJwks(token)).toBe(USER);
    const unknown = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "k2" }).setIssuer("privy.io").setAudience(APP_ID).setSubject(USER).setExpirationTime("1h").sign(keys.privateKey);
    expect(await viaJwks(unknown)).toBeNull();
  });

  it("fails closed with an outage error when Privy's key set is invalid or ambiguous", async () => {
    const token = await sign();
    for (const failure of [new errors.JWKSInvalid(), new errors.JWKSMultipleMatchingKeys(), new errors.JWKSTimeout(), new TypeError("fetch failed")]) {
      const broken = createPrivyVerifier(APP_ID, async () => Promise.reject(failure));
      await expect(broken(token)).rejects.toThrow("Privy key set unavailable");
    }
  });

  it("rejects expired tokens and tokens without exp", async () => {
    expect(await verify(await sign({ exp: Math.floor(Date.now() / 1000) - 5 }))).toBeNull();
    expect(await verify(await sign({ exp: null }))).toBeNull();
  });

  it("rejects the wrong audience or issuer", async () => {
    expect(await verify(await sign({ aud: "anotherapp000000000000001" }))).toBeNull();
    expect(await verify(await sign({ iss: "privy.io.evil" }))).toBeNull();
  });

  it("rejects other keys, other algorithms and unsigned tokens", async () => {
    expect(await verify(await sign({}, other.privateKey))).toBeNull();
    const rsa = await generateKeyPair("RS256");
    expect(await createPrivyVerifier(APP_ID, rsa.publicKey)(await sign({}, rsa.privateKey, "RS256"))).toBeNull();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    expect(await verify(unsigned({ sub: USER, iss: "privy.io", aud: APP_ID, exp }))).toBeNull();
    expect(await verify(unsigned({ sub: USER, iss: "privy.io", aud: APP_ID, exp }, { alg: "HS256", typ: "JWT" }))).toBeNull();
  });

  it("rejects garbage and a missing or malformed subject", async () => {
    for (const token of ["", "garbage", "a.b.c", `${await sign()}x`]) expect(await verify(token)).toBeNull();
    expect(await verify(await sign({ sub: null }))).toBeNull();
    expect(await verify(await sign({ sub: "user-1" }))).toBeNull();
  });

  it("reads only a well-formed bearer header", () => {
    const headers = (value?: string) => new Headers(value === undefined ? {} : { authorization: value });
    expect(bearerToken(headers("Bearer aaa.bbb.ccc"))).toBe("aaa.bbb.ccc");
    expect(bearerToken(headers())).toBeNull();
    expect(bearerToken(headers("Basic aaa.bbb.ccc"))).toBeNull();
    expect(bearerToken(headers("Bearer aaa.bbb"))).toBeNull();
    expect(bearerToken(headers(`Bearer ${"a".repeat(5000)}.b.c`))).toBeNull();
    expect(isPrivyUserId(USER)).toBe(true);
    expect(isPrivyUserId("did:privy:")).toBe(false);
  });
});
