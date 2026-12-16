// Tests for script tools: tools.yaml checks, inputs that must match before a script runs, output and timeouts, and the feature test that
// serves a script connector with `factory integrations serve` and calls its tool over MCP, and verifies it with `integrations verify`.
// The Wizard starts a script connector on the factory CLI it ships with.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fillArgs, inputSchema, readScriptTools, runScript, type ScriptTool } from "../src/scripts.ts";
import { CLI } from "./cli-repo.ts";
import { runOf } from "../wizard/server/connectors.ts";

const ECHO = "console.log(JSON.stringify(process.argv.slice(1)))";
const stock: ScriptTool = {
  name: "erp_stock_level",
  description: "Stock on hand for one item",
  run: [process.execPath, "-e", ECHO, "--", "--item={item}", "{count}"],
  inputs: { item: { type: "string", description: "Item number", pattern: "[A-Z0-9-]{1,20}" }, count: { type: "integer", description: "How many" } },
};

function connectorDir(tools: unknown, extra: Record<string, unknown> = {}): { repo: string; dir: string } {
  const repo = mkdtempSync(join(tmpdir(), "scripts-"));
  const dir = join(repo, "integrations/erp");
  mkdirSync(dir, { recursive: true });
  cpSync("integrations/scripts.schema.json", join(repo, "integrations/scripts.schema.json"));
  cpSync("integrations/connector.schema.json", join(repo, "integrations/connector.schema.json"));
  writeFileSync(join(dir, "tools.yaml"), stringify({ tools }));
  const connector = { name: "erp", description: "ERP reports", owner: "@ada", environment: "sandbox", status: "draft", hosts: [], secrets: [] };
  const run = { command: "factory", args: ["integrations", "serve", "erp"] };
  writeFileSync(
    join(dir, "connector.yaml"),
    stringify({ ...connector, run, tools: { read: ["erp_stock_level"], write: [], irreversible: [], deny: [] }, ...extra }),
  );
  return { repo, dir };
}

test("tools.yaml is checked: schema, a pattern for every string input, and only known placeholders", () => {
  const { dir } = connectorDir([stock]);
  assert.deepEqual(
    readScriptTools(dir).map((t) => t.name),
    ["erp_stock_level"],
  );
  assert.throws(() => readScriptTools(connectorDir([{ ...stock, run: [] }]).dir), /\/tools\/0\/run must NOT have fewer than 1 items/);
  assert.throws(
    () => readScriptTools(connectorDir([{ ...stock, inputs: { ...stock.inputs, item: { type: "string", description: "x" } } }]).dir),
    /input item needs a pattern/,
  );
  assert.throws(() => readScriptTools(connectorDir([{ ...stock, inputs: {} }]).dir), /uses \{item\}, which is not in its inputs/);
  assert.throws(() => readScriptTools(connectorDir([stock, stock]).dir), /two tools are named erp_stock_level/);
});

test("inputs fill whole arguments only after they match; anything else is refused", () => {
  assert.deepEqual(fillArgs(stock, { item: "A-100", count: 2 }), ["-e", ECHO, "--", "--item=A-100", "2"]);
  assert.throws(() => fillArgs(stock, { item: "A-100; rm -rf /", count: 2 }), /item does not match/);
  assert.throws(() => fillArgs(stock, { item: "A-100", count: "2" }), /count must be a whole number/);
  assert.throws(() => fillArgs(stock, { item: "A-100" }), /count is missing/);
  assert.throws(() => fillArgs(stock, { item: "A-100", count: 1, more: "x" }), /more is not an input/);
  assert.deepEqual(inputSchema(stock).required, ["item", "count"]);
});

test("a script returns its output, a failing or slow script is an error, and a refused input never runs", async () => {
  const ran = await runScript(stock, { item: "A-100", count: 3 }, tmpdir());
  assert.deepEqual({ ...ran, text: JSON.parse(ran.text) }, { text: ["--item=A-100", "3"], isError: false });
  const fails = await runScript({ ...stock, run: [process.execPath, "-e", "console.error('no db'); process.exit(3)"], inputs: {} }, {}, tmpdir());
  assert.equal(fails.isError, true);
  assert.match(fails.text, /no db/);
  const slow = await runScript({ ...stock, run: [process.execPath, "-e", "setTimeout(() => {}, 5000)"], inputs: {}, timeout_seconds: 1 }, {}, tmpdir());
  assert.match(slow.text, /stopped after 1 seconds/);
  const big = await runScript({ ...stock, run: [process.execPath, "-e", "process.stdout.write('x'.repeat(50000))"], inputs: {} }, {}, tmpdir());
  assert.match(big.text, /\(output cut at 20 KB\)$/);
  assert.equal((await runScript(stock, { item: "bad item", count: 1 }, tmpdir())).text, "refused: item does not match [A-Z0-9-]{1,20}");
});

test("feature: factory integrations serve offers tools.yaml over MCP, and verify checks it against connector.yaml", async () => {
  const { repo } = connectorDir([stock]);
  const transport = new StdioClientTransport({ command: process.execPath, args: [CLI, "integrations", "serve", "erp"], cwd: repo, stderr: "pipe" });
  const client = new Client({ name: "test", version: "0.1.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["erp_stock_level"],
    );
    const result = (await client.callTool({ name: "erp_stock_level", arguments: { item: "B-7", count: 1 } })) as { content: { text: string }[] };
    assert.deepEqual(JSON.parse(result.content[0].text), ["--item=B-7", "1"]);
    const refused = (await client.callTool({ name: "erp_stock_level", arguments: { item: "$(whoami)", count: 1 } })) as { isError: boolean };
    assert.equal(refused.isError, true);
  } finally {
    await client.close();
  }
  const verify = (cwd: string) => execFileSync(process.execPath, [CLI, "integrations", "verify", "erp"], { cwd, encoding: "utf8", stdio: "pipe" });
  assert.match(verify(repo), /✓ contract erp: no violations/);
  const drift = connectorDir([stock], { tools: { read: ["erp_other"], write: [], irreversible: [], deny: [] } });
  assert.throws(() => verify(drift.repo), /tool "erp_stock_level" is offered but not in connector.yaml/);
});

test("the Wizard runs a script connector on its own factory CLI, and any other connector as written", () => {
  const serve = runOf({ run: { command: "factory", args: ["integrations", "serve", "erp"] } }, "/app/factory.js");
  assert.deepEqual(serve, {
    command: process.execPath,
    args: ["/app/factory.js", "integrations", "serve", "erp"],
    env: [{ name: "ELECTRON_RUN_AS_NODE", value: "1" }],
  });
  assert.deepEqual(runOf({ run: { command: "npx", args: ["tsx", "server.mts"] } }), { command: "npx", args: ["tsx", "server.mts"], env: [] });
});
