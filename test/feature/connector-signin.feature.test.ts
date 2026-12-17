// Feature test for browser sign-in in the Store: the real Wizard runs on a test repo with a "books" connector that signs in with the browser.
// The client ID and secret come from the environment, a Node script plays the browser (FACTORY_WIZARD_BROWSER) and answers the loopback
// redirect, and a local token server swaps the code. The test clicks "Sign in with the browser" and reads the answer in the card.
// Linux CI has no secure store, so there the refresh token is not saved and the card says so; Windows CI saves it.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPage, openWizard, type Wizard } from "./wizard.ts";

const port = 20000 + Math.floor(Math.random() * 20000);
const swaps: URLSearchParams[] = [];
let tokens: Server;
let wizard: Wizard;

const browser = `const url = new URL(process.argv[2]);
const back = url.searchParams.get("redirect_uri");
await fetch(back + "?code=c0de&realmId=4620&state=" + url.searchParams.get("state"));
`;

function yaml(tokenPort: number): string {
  return `name: books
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
secrets: []
signin:
  authorize: https://login.books.example.com/authorize
  token: http://127.0.0.1:${tokenPort}/token
  scope: books.read
  client_id: BOOKS_CLIENT_ID
  client_secret: BOOKS_CLIENT_SECRET
  refresh: BOOKS_REFRESH
  port: ${port}
  from_callback: { realmId: BOOKS_REALM }
tools: { read: [books_list], write: [], irreversible: [], deny: [] }
`;
}

before(async () => {
  tokens = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      swaps.push(new URLSearchParams(body));
      res.writeHead(200, { "content-type": "application/json", connection: "close" }).end(JSON.stringify({ access_token: "a", refresh_token: "r1" }));
    });
  });
  await new Promise<void>((done) => tokens.listen(0, "127.0.0.1", done));
  const address = tokens.address();
  const tokenPort = typeof address === "object" && address ? address.port : 0;
  const script = join(mkdtempSync(join(tmpdir(), "signin-browser-")), "browser.mjs");
  writeFileSync(script, browser);
  const env = { BOOKS_CLIENT_ID: "cid", BOOKS_CLIENT_SECRET: "cs", FACTORY_WIZARD_BROWSER: script };
  wizard = await openWizard({ files: { "integrations/books/connector.yaml": yaml(tokenPort) }, env });
});

after(async () => {
  await wizard?.close();
  tokens?.close();
});

test("Sign in with the browser swaps the code and shows that the token is saved", { timeout: 120_000 }, async () => {
  const { page } = wizard;
  await openPage(page, "Store");
  await page.getByRole("button", { name: /books/ }).first().click();
  const form = page.getByRole("form", { name: "Connect books" });
  await form.getByRole("button", { name: "Sign in with the browser" }).click();
  await form.getByText(/Signed in\. Saved the token and BOOKS_REALM\.|no secure store for keys/).waitFor({ timeout: 30_000 });
  assert.equal(swaps.length, 1, "the code was swapped once");
  assert.equal(swaps[0]!.get("code"), "c0de");
  assert.equal(swaps[0]!.get("redirect_uri"), `http://localhost:${port}/callback`);
  assert.ok(swaps[0]!.get("code_verifier"), "the swap sends the PKCE verifier");
});
