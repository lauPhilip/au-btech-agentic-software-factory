#!/usr/bin/env node
// Factory Desk server: serves the local UI and its WebSocket on 127.0.0.1 only. Usage: npm run desk -- [--repo <path>] [--port <n>]
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { authorize, authorizeSocket, newToken, sessionCookie, tokenMatches } from "./auth.ts";
import { Hub } from "./hub.ts";
import { readConfig, Sessions, type Connect } from "./sessions.ts";

export interface DeskOptions {
  repo: string;
  port: number;
  token?: string;
  connect?: Connect;
  uiDir?: string;
}

export interface Desk {
  server: Server;
  hub: Hub;
  sessions: Sessions;
  url: string;
  port: number;
  close(): Promise<void>;
}

const UI_DIR = resolve(import.meta.dirname, "../../dist/desk-ui");
const NOT_BUILT = `<!doctype html><title>Factory Desk</title><p>The Desk UI is not built yet. Run <code>npm run desk:build</code>.</p>`;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export function csp(port: number): string {
  return [
    "default-src 'self'",
    `connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
  ].join("; ");
}

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, port = 0): void {
  res.writeHead(status, {
    "content-type": type,
    "x-content-type-options": "nosniff",
    "content-security-policy": csp(port),
  });
  res.end(body);
}

export function uiFile(dir: string, path: string): string | undefined {
  const file = resolve(dir, `.${path === "/" ? "/index.html" : decodeURIComponent(path)}`);
  if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return undefined;
  return file;
}

function route(req: IncomingMessage, res: ServerResponse, repo: string, port: number, uiDir: string): void {
  const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  if (path === "/api/health") return send(res, 200, "application/json", JSON.stringify({ ok: true, repo }), port);
  const file = uiFile(uiDir, path);
  if (file) return send(res, 200, TYPES[extname(file)] ?? "application/octet-stream", readFileSync(file), port);
  if (path === "/") return send(res, 200, TYPES[".html"], NOT_BUILT, port);
  send(res, 404, "text/plain", "not found", port);
}

export async function startDesk(options: DeskOptions): Promise<Desk> {
  const token = options.token ?? newToken();
  const repo = resolve(options.repo);
  const hub: Hub = new Hub(() => ({ type: "hello", data: { repo, sessions: sessions.list() } }));
  const sessions: Sessions = new Sessions(repo, hub, readConfig(repo), options.connect);
  sessions.register();
  let port = options.port;

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const given = url.searchParams.get("token") ?? undefined;
    if (url.pathname === "/" && tokenMatches(given, token)) {
      res.writeHead(302, { location: "/", "set-cookie": sessionCookie(token) });
      return res.end();
    }
    if (!authorize(req, token, port)) return send(res, 403, "text/plain", "forbidden");
    route(req, res, repo, port, options.uiDir ?? UI_DIR);
  });

  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (path !== "/ws" || !authorizeSocket(req, token, port)) {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    hub.upgrade(req, socket, head);
  });

  await new Promise<void>((done) => server.listen(options.port, "127.0.0.1", done));
  const address = server.address();
  port = typeof address === "object" && address ? address.port : options.port;
  const close = async () => {
    await sessions.closeAll();
    hub.close();
    await new Promise<void>((done) => server.close(() => done()));
  };
  return { server, hub, sessions, port, url: `http://127.0.0.1:${port}/?token=${token}`, close };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { repo: { type: "string", default: "." }, port: { type: "string", default: "4545" } } });
  const desk = await startDesk({ repo: values.repo, port: Number(values.port) });
  console.log(`Factory Desk is running for ${resolve(values.repo)}`);
  console.log(`Open ${desk.url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
