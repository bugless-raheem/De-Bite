import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";

export const ADMIN_COOKIE = "debite_admin_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 8;

function getSecret(name: string) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`${name} is required.`);
  return value;
}

export function sessionSignature(expiresAt: number) {
  return createHmac("sha256", getSecret("SESSION_SECRET"))
    .update(`admin:${expiresAt}`)
    .digest("hex");
}

export function createSessionToken() {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  return `${expiresAt}.${sessionSignature(expiresAt)}`;
}

export function parseCookies(request: Request) {
  return Object.fromEntries(
    (request.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([name, value]) => name && value)
      .map(([name, ...value]) => [name, decodeURIComponent(value.join("="))]),
  );
}

export function hasAdminSession(request: Request) {
  const token = parseCookies(request)[ADMIN_COOKIE];
  const [rawExpiry, signature] = token?.split(".") ?? [];
  const expiresAt = Number(rawExpiry);
  if (!signature || !Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expected = sessionSignature(expiresAt);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

export function requireAdmin(request: Request, response: Response) {
  if (hasAdminSession(request)) return true;
  response.status(401).json({ error: "Admin authentication required" });
  return false;
}

export function sameSecret(actual: string, expected: string) {
  const actualHash = createHash("sha256").update(actual).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}
