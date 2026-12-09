// Tests for the rule checks in src/checks/ and the Factory Desk server in desk/server/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkCommit, checkCommits } from "../src/checks/commits.ts";
import { checkPrSize } from "../src/checks/pr-size.ts";
import { checkFile, isCodeFile } from "../src/checks/files.ts";
import { checkAutonomy } from "../src/checks/autonomy.ts";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { serverEntry, toolPolicy } from "../src/integrations.ts";
import { isLocalHost, isLocalOrigin, readCookie, tokenMatches } from "../desk/server/auth.ts";
import { startDesk } from "../desk/server/main.ts";
import { WebSocket } from "ws";

const schema = JSON.parse(readFileSync(new URL("../factory/autonomy.schema.json", import.meta.url), "utf8"));

const trailer = "\n\nCo-authored-by: Lau <92298088+lauPhilip@users.noreply.github.com>";
const ok = { sha: "a".repeat(40), message: `(add): new check${trailer}`, files: ["a.ts", "b.ts"] };

test("a commit that follows every rule passes", () => {
  assert.deepEqual(checkCommit(ok), []);
  assert.deepEqual(checkCommit({ ...ok, files: ["a", "b", "c"] }), []);
});

test("too few or too many files are flagged", () => {
  assert.deepEqual(checkCommit({ ...ok, files: ["a"] }).map((v) => v.rule), ["files-per-commit"]);
  assert.deepEqual(checkCommit({ ...ok, files: ["a", "b", "c", "d"] }).map((v) => v.rule), ["files-per-commit"]);
});

test("a missing or unknown tag is flagged", () => {
  for (const subject of ["add new check", "(feat): new check", "(add):no space", "add: new check"]) {
    const rules = checkCommit({ ...ok, message: `${subject}${trailer}` }).map((v) => v.rule);
    assert.deepEqual(rules, ["tag-prefix"], subject);
  }
});

test("a missing co-author trailer is flagged", () => {
  assert.deepEqual(checkCommit({ ...ok, message: "(fix): bug" }).map((v) => v.rule), ["co-author"]);
});

test("Dependabot is exempt from file count and co-author, but not from the tag", () => {
  const bump = { sha: "c".repeat(40), message: "(chore): Bump x", files: ["package.json"], author: "dependabot[bot]" };
  assert.deepEqual(checkCommit(bump), []);
  assert.deepEqual(checkCommit({ ...bump, message: "Bump x" }).map((v) => v.rule), ["tag-prefix"]);
  assert.deepEqual(checkCommit({ ...bump, author: "someone[bot]" }).map((v) => v.rule), ["files-per-commit", "co-author"]);
});

test("violations from several commits are collected", () => {
  const bad = { sha: "b".repeat(40), message: "oops", files: ["a"] };
  assert.equal(checkCommits([ok, bad, ok]).length, 3);
});

test("a pull request with more than 8 files is flagged", () => {
  const files = (n: number) => Array.from({ length: n }, (_, i) => `f${i}.ts`);
  assert.deepEqual(checkPrSize(files(8), "main..HEAD"), []);
  assert.deepEqual(checkPrSize(files(9), "main..HEAD").map((v) => v.rule), ["pr-size"]);
});

test("comments are allowed only in the file header", () => {
  assert.deepEqual(checkFile("a.ts", "#!/usr/bin/env node\n// header\n\nconst a = 1;\n"), []);
  const rules = checkFile("a.ts", "// header\nconst a = 1;\n// later\n/* block */\n").map((v) => v.rule);
  assert.deepEqual(rules, ["comment-placement", "comment-placement"]);
});

test("files over 300 lines of code are flagged, blank lines excluded", () => {
  assert.deepEqual(checkFile("a.scss", "a{}\n\n".repeat(300)), []);
  assert.deepEqual(checkFile("a.scss", "a{}\n".repeat(301)).map((v) => v.rule), ["file-size"]);
  assert.equal(isCodeFile("README.md"), false);
});

test("the autonomy map is validated against its schema", () => {
  const zone = { name: "docs", paths: ["**/*.md"], level: 3, owner: "@lau", gates: ["ci"] };
  assert.deepEqual(checkAutonomy({ version: 1, default_level: 1, zones: [zone] }, schema), []);
  assert.deepEqual(checkAutonomy({ version: 1, default_level: 1, zones: [{ ...zone, level: 7 }] }, schema).map((v) => v.rule), ["autonomy-schema"]);
  assert.deepEqual(checkAutonomy({ version: 1, default_level: 1, zones: [zone, zone] }, schema).map((v) => v.rule), ["autonomy-duplicate-zone"]);
});

test("connector modules are validated and each tool sits in one class", () => {
  const connectorSchema = JSON.parse(readFileSync(new URL("../integrations/connector.schema.json", import.meta.url), "utf8"));
  const economic = loadConnector("economic");
  assert.deepEqual(checkConnector(economic, connectorSchema, "economic"), []);
  const twice = { ...economic, tools: { ...economic.tools, deny: [...economic.tools.deny, "economic_book_draft_invoice"] } };
  assert.deepEqual(checkConnector(twice, connectorSchema, "economic").map((v) => v.rule), ["connector-tool-class"]);
  assert.deepEqual(checkConnector({ ...economic, environment: "production" }, connectorSchema, "economic").map((v) => v.rule), ["connector-schema"]);
});

test("a connector becomes a pinned MCP server and a tool policy", () => {
  const economic = loadConnector("economic");
  assert.deepEqual(serverEntry(economic).args, ["-y", "@available-dev/e-conomic-mcp@0.3.0"]);
  assert.equal(serverEntry(economic).env.ECONOMIC_APP_SECRET_TOKEN, "${ECONOMIC_APP_SECRET_TOKEN}");
  const policy = toolPolicy(economic);
  assert.ok(policy.approval.includes("mcp__economic__economic_book_draft_invoice"));
  assert.deepEqual(policy.deny, ["mcp__economic__economic_request"]);
});

test("desk auth accepts only the run token on a local host and origin", () => {
  assert.ok(tokenMatches("abc", "abc"));
  assert.ok(!tokenMatches("abd", "abc") && !tokenMatches(undefined, "abc") && !tokenMatches("ab", "abc"));
  assert.ok(isLocalHost("127.0.0.1:4545", 4545) && isLocalHost("localhost:4545", 4545));
  assert.ok(!isLocalHost("evil.example:4545", 4545) && !isLocalHost("127.0.0.1:80", 4545));
  assert.ok(isLocalOrigin("http://localhost:4545", 4545) && !isLocalOrigin("https://evil.example", 4545));
  assert.equal(readCookie("a=1; factory_desk=t0k=n"), "t0k=n");
});

test("desk server needs the token cookie for pages and sockets", async () => {
  const desk = await startDesk({ repo: ".", port: 0, token: "secret" });
  const base = `http://127.0.0.1:${desk.port}`;
  try {
    assert.equal((await fetch(`${base}/api/health`)).status, 403);
    const login = await fetch(`${base}/?token=secret`, { redirect: "manual" });
    assert.equal(login.status, 302);
    const cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.equal((await fetch(`${base}/api/health`, { headers: { cookie } })).status, 200);

    const hello = await new Promise<string>((done, fail) => {
      const ws = new WebSocket(`ws://127.0.0.1:${desk.port}/ws`, { headers: { cookie, origin: base } });
      ws.on("message", (m) => (ws.close(), done(JSON.parse(m.toString()).type)));
      ws.on("error", fail);
    });
    assert.equal(hello, "hello");
    const refused = await new Promise<boolean>((done) => {
      const ws = new WebSocket(`ws://127.0.0.1:${desk.port}/ws`, { headers: { cookie, origin: "https://evil.example" } });
      ws.on("open", () => (ws.close(), done(false)));
      ws.on("error", () => done(true));
    });
    assert.ok(refused);
  } finally {
    await desk.close();
  }
});
