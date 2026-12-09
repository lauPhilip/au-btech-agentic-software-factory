// Local-only access for the Desk server: a random per-run token, kept in a SameSite cookie, plus Host and Origin checks against DNS rebinding and other sites.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const COOKIE = "factory_desk";
export const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

export function tokenMatches(given: string | undefined, token: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isLocalHost(host: string | undefined, port: number): boolean {
  return LOCAL_HOSTS.some((h) => host === `${h}:${port}`);
}

export function isLocalOrigin(origin: string | undefined, port: number): boolean {
  return LOCAL_HOSTS.some((h) => origin === `http://${h}:${port}`);
}

export function readCookie(header: string | undefined, name = COOKIE): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

export function sessionCookie(token: string): string {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`;
}

export function authorize(req: IncomingMessage, token: string, port: number): boolean {
  return isLocalHost(req.headers.host, port) && tokenMatches(readCookie(req.headers.cookie), token);
}

export function authorizeSocket(req: IncomingMessage, token: string, port: number): boolean {
  return authorize(req, token, port) && isLocalOrigin(req.headers.origin, port);
}
