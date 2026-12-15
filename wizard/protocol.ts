// Factory Wizard UI protocol: answers wizard:// requests from the window with files from the built UI folder only, each with a strict CSP.
// base-uri, form-action and frame-ancestors don't fall back to default-src, so they are set on their own.
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";

export const SCHEME = "wizard";
export const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

export function uiPath(dir: string, path: string): string | undefined {
  const file = resolve(dir, `.${path === "/" ? "/index.html" : decodeURIComponent(path)}`);
  if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return undefined;
  return file;
}

export function uiResponse(dir: string, url: string): Response {
  const file = uiPath(resolve(dir), new URL(url).pathname);
  if (!file) return new Response("not found", { status: 404, headers: { "content-security-policy": CSP } });
  const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-security-policy": CSP };
  return new Response(readFileSync(file), { headers });
}
