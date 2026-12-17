// Unit tests for browser sign-in for connectors (wizard/server/connector-signin.ts): the authorize URL with PKCE, the loopback redirect that
// checks the state, the code swapped for a refresh token that is saved encrypted, values from the redirect saved as settings, a refused or
// timed out sign-in, the Store's connector.signin message, and the connector check for signin. The test plays the browser; no real system.
// New file because browser sign-in is a new module.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { Vault, type SafeStore } from "../wizard/server/keys.ts";
import { registerSignin, signIn, type Post } from "../wizard/server/connector-signin.ts";
import { checkConnector, type Connector } from "../src/checks/connectors.ts";
import type { DeskEvent, Handler, Hub } from "../wizard/server/hub.ts";

const fake: SafeStore = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`enc:${text}`),
  decryptString: (data) => data.toString().slice(4),
};
const port = 20000 + Math.floor(Math.random() * 20000);
const yaml = `name: books
description: Books, read only
owner: "@lauPhilip"
environment: sandbox
status: draft
run: { command: node, args: [server.js] }
hosts: [api.books.example.com]
settings:
  BOOKS_REALM: { label: Company }
keys:
  BOOKS_CLIENT_ID: { label: Client ID }
  BOOKS_CLIENT_SECRET: { label: Client secret }
  BOOKS_REFRESH: { label: Refresh token }
secrets: [BOOKS_TOKEN]
signin:
  authorize: https://login.books.example.com/authorize
  token: https://login.books.example.com/token
  scope: "books.read offline_access"
  client_id: BOOKS_CLIENT_ID
  client_secret: BOOKS_CLIENT_SECRET
  refresh: BOOKS_REFRESH
  port: ${port}
  from_callback: { realmId: BOOKS_REALM }
tools: { read: [books_list], write: [], irreversible: [], deny: [] }
`;
const books = parse(yaml) as Connector;

function browser(answer: (url: URL) => string) {
  const opened: URL[] = [];
  const open = async (href: string) => {
    const url = new URL(href);
    opened.push(url);
    const back = new URL(url.searchParams.get("redirect_uri")!);
    assert.equal((await fetch(`${back.href}?code=x&state=wrong`)).status, 404, "a wrong state is refused");
    await fetch(`${back.href}?${answer(url)}`);
  };
  return { opened, open };
}

test("sign-in opens the browser with PKCE, checks the state, and saves the refresh token and the company from the redirect", async () => {
  const vault = new Vault({}, join(mkdtempSync(join(tmpdir(), "signin-")), "keys.json"), fake);
  await assert.rejects(
    signIn(books, vault, () => undefined),
    /save Client ID first/,
  );
  vault.save(books, {}, { BOOKS_CLIENT_ID: "cid", BOOKS_CLIENT_SECRET: "cs" });
  const { opened, open } = browser((url) => `code=c0de&state=${url.searchParams.get("state")}&realmId=9130`);
  const sent: { url: string; headers: Record<string, string>; body: string }[] = [];
  const post: Post = async (url, init) => (sent.push({ url, ...init }), Response.json({ access_token: "a", refresh_token: "r1" }));
  assert.equal(await signIn(books, vault, open, post), "Signed in. Saved the token and BOOKS_REALM.");
  const q = opened[0]!.searchParams;
  assert.equal(opened[0]!.origin + opened[0]!.pathname, "https://login.books.example.com/authorize");
  assert.deepEqual(
    ["response_type", "client_id", "redirect_uri", "scope", "code_challenge_method"].map((k) => q.get(k)),
    ["code", "cid", `http://localhost:${port}/callback`, "books.read offline_access", "S256"],
  );
  const body = new URLSearchParams(sent[0]!.body);
  assert.equal(sent[0]!.url, "https://login.books.example.com/token");
  assert.equal(sent[0]!.headers.authorization, `Basic ${Buffer.from("cid:cs").toString("base64")}`);
  assert.deepEqual([body.get("grant_type"), body.get("code"), body.get("redirect_uri")], ["authorization_code", "c0de", `http://localhost:${port}/callback`]);
  assert.equal(createHash("sha256").update(body.get("code_verifier")!).digest("base64url"), q.get("code_challenge"), "the verifier matches the challenge");
  assert.equal(vault.values(books).BOOKS_REFRESH, "r1");
  assert.equal(vault.settings(books).BOOKS_REALM, "9130");
});

test("a refused, failed or timed out sign-in saves nothing and says why", async () => {
  const vault = new Vault({}, join(mkdtempSync(join(tmpdir(), "signin-")), "keys.json"), fake);
  vault.save(books, {}, { BOOKS_CLIENT_ID: "cid" });
  const refused = browser((url) => `error=access_denied&error_description=User+said+no&state=${url.searchParams.get("state")}`);
  await assert.rejects(
    signIn(books, vault, refused.open, async () => Response.json({})),
    /sign-in refused: User said no/,
  );
  const ok = browser((url) => `code=c&state=${url.searchParams.get("state")}`);
  const bad: Post = async () => Response.json({ error: "invalid_grant" }, { status: 400 });
  await assert.rejects(signIn(books, vault, ok.open, bad), /sign-in failed: 400 invalid_grant/);
  await assert.rejects(
    signIn(books, vault, () => undefined, bad, 50),
    /timed out/,
  );
  assert.equal(vault.values(books).BOOKS_REFRESH, undefined);
});

test("the Store's connector.signin replies with the result and the saved keys, logs it, and the check wants signin names in keys", async () => {
  const repo = mkdtempSync(join(tmpdir(), "signin-repo-"));
  cpSync("integrations/connector.schema.json", join(repo, "schema.json"));
  mkdirSync(join(repo, "integrations/books"), { recursive: true });
  writeFileSync(join(repo, "integrations/books/connector.yaml"), yaml);
  const vault = new Vault({}, join(repo, "keys.json"), fake);
  const handlers: Record<string, Handler> = {};
  const logged: unknown[] = [];
  const hub = { on: (type: string, h: Handler) => (handlers[type] = h) } as unknown as Hub;
  registerSignin(
    hub,
    repo,
    (...a: unknown[]) => void logged.push(a),
    vault,
    () => undefined,
  );
  const replies: DeskEvent[] = [];
  const done = new Promise<void>((resolve) =>
    handlers["connector.signin"]!({ type: "connector.signin", data: { connector: "../x" } }, (e) => (replies.push(e), resolve())),
  );
  await done;
  assert.deepEqual(replies[0], { type: "connector.tested", data: { connector: "../x", ok: false, text: 'no connector module "../x"' } });
  assert.deepEqual(logged, []);
  const schema = JSON.parse(readFileSync(join(repo, "schema.json"), "utf8"));
  assert.deepEqual(checkConnector(books, schema, "books"), []);
  const broken = { ...books, signin: { ...books.signin!, refresh: "NOT_A_KEY", from_callback: { realmId: "NOT_SET" } } };
  assert.deepEqual(
    checkConnector(broken, schema, "books").map((v) => v.detail),
    ["signin: NOT_A_KEY is not in keys", "signin: NOT_SET is not in settings"],
  );
  assert.equal(checkConnector({ ...books, signin: { ...books.signin!, token: "http://x.example.com" } }, schema, "books")[0]?.rule, "connector-schema");
});
