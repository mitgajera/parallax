import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey, type KeyInput } from "jose";
import { privyAppId } from "@/lib/env";

export const PRIVY_ISSUER = "privy.io";
const PRIVY_USER_PATTERN = /^did:privy:[A-Za-z0-9_-]{1,128}$/;
const BEARER_PATTERN = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const MAX_TOKEN_LENGTH = 4096;

export type PrivyVerifier = (token: string) => Promise<string | null>;

export function isPrivyUserId(value: string): boolean {
  return PRIVY_USER_PATTERN.test(value);
}

export function bearerToken(headers: Headers): string | null {
  const value = headers.get("authorization");
  if (!value || value.length > MAX_TOKEN_LENGTH) return null;
  return BEARER_PATTERN.exec(value)?.[1] ?? null;
}

export function createPrivyVerifier(appId: string, key: KeyInput | JWTVerifyGetKey): PrivyVerifier {
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["ES256"],
        issuer: PRIVY_ISSUER,
        audience: appId,
        requiredClaims: ["exp", "sub"],
      });
      return typeof payload.sub === "string" && isPrivyUserId(payload.sub) ? payload.sub : null;
    } catch (error) {
      if (
        !(error instanceof errors.JOSEError) ||
        error instanceof errors.JWKSTimeout ||
        error instanceof errors.JWKSInvalid ||
        error instanceof errors.JWKSMultipleMatchingKeys ||
        error.code === "ERR_JOSE_GENERIC"
      ) {
        throw new Error("Privy key set unavailable");
      }
      return null;
    }
  };
}

let shared: PrivyVerifier | null | undefined;

export function privyVerifier(): PrivyVerifier | null {
  if (shared !== undefined) return shared;
  const appId = privyAppId();
  shared = appId ? createPrivyVerifier(appId, createRemoteJWKSet(new URL(`https://auth.privy.io/api/v1/apps/${appId}/jwks.json`))) : null;
  return shared;
}
