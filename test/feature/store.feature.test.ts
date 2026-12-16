// Feature tests for the connector store: the real Wizard runs on a test repo with two drafts (e-conomic and signals, not the connectors
// added later) and a reviewed connector. The tests open the Store page from the Desktop, use the shelves and the search, open a card to see its hosts, the draft warning and what each tool may do, and add a
// connector to the project with its button, which writes project.yaml and the event log and shows it under Added. The sap connector alone
// forms the lethal trio, so adding it shows a warning until it is removed. Its Connect form saves a host and a password the way a person would,
// and Test connection starts a small fake sap connector and shows its answer.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
const sap = `name: sap
description: SAP S/4HANA, read only
owner: "@lauPhilip"
environment: sandbox
status: reviewed
run: { command: node, args: [integrations/sap/server.mjs] }
hosts: [my.s4hana.example.com]
secrets: []
tools: { read: [sap_list_orders, sap_read_notes], write: [sap_post_order], irreversible: [], deny: [] }
tags: { private_data: [sap_list_orders], untrusted_input: [sap_read_notes] }
settings: { SAP_HOST: { label: SAP host, help: Your test system } }
keys: { SAP_PASSWORD: { label: Password } }
check: sap_list_orders
`;
const sdk = pathToFileURL(resolve("node_modules/@modelcontextprotocol/sdk/dist/esm")).href;
const server = `import { Server } from "${sdk}/server/index.js";
import { StdioServerTransport } from "${sdk}/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "${sdk}/types.js";
const tools = ["sap_list_orders", "sap_read_notes", "sap_post_order"].map((name) => ({ name, inputSchema: { type: "object" } }));
const s = new Server({ name: "sap", version: "1" }, { capabilities: { tools: {} } });
s.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
s.setRequestHandler(CallToolRequestSchema, () => ({ content: [{ type: "text", text: "3 orders on " + process.env.SAP_HOST }] }));
await s.connect(new StdioServerTransport());
`;
let repo: string;

function find(dir: string, name: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isFile() && entry.name === name) return path;
    if (entry.isDirectory()) {
      const found = find(path, name);
      if (found) return found;
    }
  }
  return undefined;
}
let home: string;
let wizard: Wizard;

const names = () => wizard.eval<string[]>(`[...document.querySelectorAll(".store__name")].map((n) => n.textContent.trim()).sort()`);
const SEARCH = {
  invoices: `(() => { const i = document.querySelector('input[aria-label="Search connectors"]'); i.value = "invoices"; i.dispatchEvent(new Event("input")); })()`,
  none: `(() => { const i = document.querySelector('input[aria-label="Search connectors"]'); i.value = "nothing like this"; i.dispatchEvent(new Event("input")); })()`,
  clear: `(() => { const i = document.querySelector('input[aria-label="Search connectors"]'); i.value = ""; i.dispatchEvent(new Event("input")); })()`,
} as const;
const search = (key: keyof typeof SEARCH) => wizard.eval(SEARCH[key]);
const settle = () => new Promise((r) => setTimeout(r, 300));

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const only = (src: string) => !/^integrations[\\/][a-z0-9-]+([\\/]|$)/.test(src) || /^integrations[\\/](economic|signals)([\\/]|$)/.test(src);
  cpSync("integrations", join(repo, "integrations"), { recursive: true, filter: only });
  mkdirSync(join(repo, "integrations/sap"));
  writeFileSync(join(repo, "integrations/sap/connector.yaml"), sap);
  writeFileSync(join(repo, "integrations/sap/server.mjs"), server);
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: local\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("the Store page opens from the Desktop and shows every connector as a card with its tool counts", async () => {
  assert.ok(await wizard.click("Desktop"));
  assert.ok(await wizard.click("Store"));
  await wizard.waitFor(/15 read · 0 write · 0 irreversible/);
  assert.deepEqual(await names(), ["economic", "sap", "signals"]);
});

test("the shelves and the search narrow the list", async () => {
  assert.ok(await wizard.click("Draft"));
  await settle();
  assert.deepEqual(await names(), ["economic", "signals"]);
  assert.ok(await wizard.click("Reviewed"));
  await settle();
  assert.deepEqual(await names(), ["sap"]);
  assert.ok(await wizard.click("All"));
  await search("invoices");
  await settle();
  assert.deepEqual(await names(), ["economic"]);
  await search("none");
  await wizard.waitFor(/No connectors match/);
  await search("clear");
});

test("opening a card shows its hosts, the draft warning and what each tool may do", async () => {
  await wizard.eval(`[...document.querySelectorAll(".store__head")].find((b) => b.textContent.includes("economic")).click()`);
  const text = await wizard.waitFor(/Calls: restapi\.e-conomic\.com/);
  assert.match(text, /Draft: not reviewed yet/);
  assert.match(text, /allowed\s+economic_get_agreement/);
});

test("Add to project writes project.yaml, the tool policy and the event log, and the card shows it as added", async () => {
  assert.ok(await wizard.click("Add to factory (draft)"));
  const file = join(repo, "factory/projects/factory/project.yaml");
  for (let i = 0; i < 40 && !readFileSync(file, "utf8").includes("- economic"); i++) await settle();
  assert.match(readFileSync(file, "utf8"), /^connectors:\n {2}- economic$/m);
  assert.ok(existsSync(join(repo, "factory/permissions.json")));
  const logs = join(repo, ".factory/wizard");
  const lines = readdirSync(logs)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(logs, f), "utf8").trim().split("\n"));
  assert.ok(lines.some((l) => /"type":"connector.added".*"actor":"human"|"actor":"human".*"type":"connector.added"/.test(l)));
});

test("Connect saves the host as text and the password only through the OS secure store, and shows it as saved", async () => {
  await wizard.eval(`[...document.querySelectorAll(".store__head")].find((b) => b.textContent.includes("sap")).click()`);
  await wizard.waitFor(/Keys stay on this PC/);
  await wizard.eval(`(() => {
    const f = document.querySelector('form[aria-label="Connect sap"]');
    f.elements.SAP_HOST.value = "s4.test.example";
    f.elements.SAP_PASSWORD.value = "pw-test-secret-9";
    f.querySelector('button[type="submit"]').click();
  })()`);
  const text = await wizard.waitFor(/Keys saved on this PC|no secure store for keys/);
  const file = find(home, "connector-keys.json");
  assert.ok(!file || !readFileSync(file, "utf8").includes("pw-test-secret-9"), "the password is never written as plain text");
  if (/Keys saved/.test(text)) {
    assert.match(readFileSync(file!, "utf8"), /"SAP_HOST": "s4.test.example"/);
    assert.match(await wizard.waitFor(/Saved\. Type a new one/), /SAP host/);
  }
  const logs = join(repo, ".factory/wizard");
  const lines = readdirSync(logs)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(logs, f), "utf8").trim().split("\n"));
  assert.ok(!lines.some((l) => l.includes("pw-test-secret-9")), "the event log never holds a key");
  await wizard.eval(`(() => {
    const f = document.querySelector('form[aria-label="Connect sap"]');
    f.elements.SAP_HOST.value = "s4.test.example";
    f.querySelector('button[type="submit"]').click();
  })()`);
  await settle();
  assert.ok(await wizard.click("Test connection"));
  assert.match(await wizard.waitFor(/Connected: 3 orders on s4\.test\.example/), /Connected/);
  await wizard.eval(`[...document.querySelectorAll(".store__head")].find((b) => b.textContent.includes("economic")).click()`);
});

test("the Added shelf shows the project's connectors, and Remove takes it out again", async () => {
  assert.ok(await wizard.click("Added"));
  await settle();
  assert.deepEqual(await names(), ["economic"]);
  assert.ok(await wizard.click("All"));
  await wizard.waitFor(/Remove from factory/);
  assert.ok(await wizard.click("Remove from factory"));
  const file = join(repo, "factory/projects/factory/project.yaml");
  for (let i = 0; i < 40 && readFileSync(file, "utf8").includes("connectors:"); i++) await settle();
  assert.doesNotMatch(readFileSync(file, "utf8"), /connectors:/);
  await wizard.waitFor(/Add to factory \(draft\)/);
});

test("a connector that completes the lethal trio shows a warning until it is removed", async () => {
  await wizard.eval(`[...document.querySelectorAll(".store__head")].find((b) => b.textContent.includes("sap")).click()`);
  assert.ok(await wizard.click("Add to factory"));
  const text = await wizard.waitFor(/Lethal trio: this project reads private data \(sap\)/);
  assert.match(text, /Threads will not start until allow_trio/);
  assert.ok(await wizard.click("Remove from factory"));
  for (let i = 0; i < 40 && (await wizard.eval<boolean>(`!!document.querySelector(".store [role=alert]")`)); i++) await settle();
  assert.equal(await wizard.eval<boolean>(`!!document.querySelector(".store [role=alert]")`), false);
});
