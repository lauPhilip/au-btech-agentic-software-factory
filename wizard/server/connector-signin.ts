// Browser sign-in for connectors whose systems need a person to approve the app once (OAuth 2.0 authorization code with PKCE, RFC 8252
// and RFC 7636), such as QuickBooks or Xero's free plan. The Wizard opens the system browser, waits for the redirect on
// http://localhost:<port>/callback (only on the loopback addresses), checks the state, swaps the code for tokens and saves the refresh
// token encrypted in the vault. Values the system adds to the redirect, such as QuickBooks' company id, can be saved as settings.
// After that the connector's mint (`factory token oauth --refresh`) keeps the refresh token fresh. FACTORY_WIZARD_BROWSER names a Node
// script that gets the URL in place of the system browser; feature tests use it to play the browser.
import { createServer, type Server } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConnector, type Connector, type Signin } from "../../src/checks/connectors.ts";
import { fill } from "../../src/connector-settings.ts";
import { keySummaries } from "./connectors.ts";
import type { Vault } from "./keys.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";

export type Open = (url: string) => unknown;
export type Post = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<Response>;

const b64 = (data: Buffer) => data.toString("base64url");
const VALUE = /^[A-Za-z0-9_.-]{1,128}$/;
const DONE = "<!doctype html><title>Signed in</title><p>Signed in. You can close this tab and go back to Factory Wizard.</p>";

function safe(url: string): string {
  if (!url.startsWith("https://") && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) throw new Error(`${url}: sign-in must use https`);
  return url;
}

function listen(server: Server, port: number, host: string): Promise<boolean> {
  return new Promise((done) => {
    server.once("error", () => done(false));
    server.listen(port, host, () => done(true));
  });
}

async function callback(port: number, state: string, start: () => unknown, waitMs: number): Promise<URLSearchParams> {
  let finish: (q: URLSearchParams | Error) => void = () => undefined;
  const result = new Promise<URLSearchParams | Error>((resolve) => (finish = resolve));
  const handle: Parameters<typeof createServer>[1] = (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (url.pathname !== "/callback" || url.searchParams.get("state") !== state) return void res.writeHead(404, { connection: "close" }).end();
    const error = url.searchParams.get("error");
    const html = error ? "<p>Sign-in was not finished. Go back to Factory Wizard.</p>" : DONE;
    res
      .writeHead(200, { "content-type": "text/html", connection: "close" })
      .end(html, () => finish(error ? new Error(`sign-in refused: ${url.searchParams.get("error_description") ?? error}`) : url.searchParams));
  };
  const servers = [createServer(handle), createServer(handle)] as const;
  const up = await Promise.all([listen(servers[0], port, "127.0.0.1"), listen(servers[1], port, "::1")]);
  if (!up.some(Boolean)) throw new Error(`port ${port} is in use; close what uses it and try again`);
  const timer = setTimeout(() => finish(new Error("sign-in timed out; try again")), waitMs);
  try {
    await start();
    const out = await result;
    if (out instanceof Error) throw out;
    return out;
  } finally {
    clearTimeout(timer);
    await Promise.all(servers.map((s) => new Promise((done) => (s.closeAllConnections(), s.close(done)))));
  }
}

interface Client {
  id: string;
  secret?: string;
  verifier: string;
  redirect: string;
}

function authorizeUrl(s: Signin, settings: Record<string, string>, client: Client, state: string): string {
  const url = new URL(safe(fill(s.authorize, settings)));
  const challenge = b64(createHash("sha256").update(client.verifier).digest());
  const params = { response_type: "code", client_id: client.id, redirect_uri: client.redirect, scope: s.scope, state, code_challenge: challenge };
  for (const [k, v] of Object.entries({ ...params, code_challenge_method: "S256" })) url.searchParams.set(k, v);
  return url.href;
}

async function exchange(url: string, client: Client, code: string, post: Post): Promise<string> {
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: client.redirect, code_verifier: client.verifier });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  if (client.secret) headers.authorization = `Basic ${Buffer.from(`${client.id}:${client.secret}`).toString("base64")}`;
  else body.set("client_id", client.id);
  const response = await post(safe(url), { method: "POST", headers, body: body.toString() });
  const json = (await response.json().catch(() => ({}))) as { refresh_token?: string; error?: string; error_description?: string };
  if (!response.ok || !json.refresh_token) throw new Error(`sign-in failed: ${response.status} ${json.error_description ?? json.error ?? "no refresh token"}`);
  return json.refresh_token;
}

export async function signIn(c: Connector, vault: Vault, open: Open, post: Post = fetch, waitMs = 300_000): Promise<string> {
  const s = c.signin;
  if (!s) throw new Error(`${c.name} has no browser sign-in`);
  const values = vault.values(c);
  const settings = vault.settings(c);
  const id = values[s.client_id];
  if (!id) throw new Error(`save ${c.keys?.[s.client_id]?.label ?? s.client_id} first, then sign in`);
  const client = { id, secret: s.client_secret && values[s.client_secret], verifier: b64(randomBytes(32)), redirect: `http://localhost:${s.port}/callback` };
  const state = b64(randomBytes(16));
  const query = await callback(s.port, state, () => open(authorizeUrl(s, settings, client, state)), waitMs);
  const refresh = await exchange(fill(s.token, settings), client, query.get("code") ?? "", post);
  const from = Object.entries(s.from_callback ?? {})
    .map(([param, name]): [string, string] => [name, query.get(param) ?? ""])
    .filter(([, v]) => VALUE.test(v));
  vault.save(c, Object.fromEntries(from), { [s.refresh]: refresh });
  return from.length ? `Signed in. Saved the token and ${from.map(([n]) => n).join(", ")}.` : "Signed in. The token is saved on this PC.";
}

export function registerSignin(hub: Hub, repo: string, log: Log, vault: Vault, open: Open): void {
  hub.on("connector.signin", (e, reply) => {
    const name = String((e.data as { connector?: string } | undefined)?.connector);
    const run = async () => {
      if (!/^[a-z0-9-]+$/.test(name) || !existsSync(join(repo, "integrations", name, "connector.yaml"))) throw new Error(`no connector module "${name}"`);
      const c = loadConnector(name, join(repo, "integrations"));
      const text = await signIn(c, vault, open);
      log(
        `connector-${c.name}`,
        "connector.connected",
        { connector: c.name, settings: [], keys: c.signin ? [c.signin.refresh] : [] },
        { actor: "human", source: "store" },
      );
      reply({ type: "connector.keys", data: keySummaries(repo, vault) });
      return { connector: c.name, ok: true, text };
    };
    void run()
      .catch((err: Error) => ({ connector: name, ok: false, text: err.message }))
      .then((data) => reply({ type: "connector.tested", data }));
  });
}
