import { createHash, timingSafeEqual } from "node:crypto";

const MIN_SECRET_LENGTH = 32;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function isAuthorizedCron(authorizationHeader: string | null, secret: string | undefined): boolean {
  const expected = secret?.trim();
  if (!expected || expected.length < MIN_SECRET_LENGTH || !authorizationHeader) return false;
  const match = /^\s*bearer\s+(\S+)\s*$/i.exec(authorizationHeader);
  if (!match) return false;
  return timingSafeEqual(digest(match[1]), digest(expected));
}
