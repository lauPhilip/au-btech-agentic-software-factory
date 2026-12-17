// Unit tests for the Wizard's connector vault (wizard/server/keys.ts) and how a connector starts with what a person saved: settings as
// plain text, keys encrypted with a fake secure store, ${NAME} filled into hosts and mint commands, keys a mint hands back saved only if
// the connector lists them, and the Store's connector.save message
// with its event log entry, and Test connection against a small fake connector. New file because the vault is a new module;
// test/connectors.test.ts covers the rest of the connector code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { NO_KEY_STORE, Vault, type SafeStore } from "../wizard/server/keys.ts";
import { connectorHosts, projectServers, registerProjectConnector, secretNames, testConnector } from "../wizard/server/connectors.ts";
import type { Handler, Hub } from "../wizard/server/hub.ts";
import { event } from "../wizard/server/log.ts";

const fake: SafeStore = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`enc:${[...text].reverse().join("")}`),
  decryptString: (data) => [...data.toString().slice(4)].reverse().join(""),
};
const none: SafeStore = { ...fake, isEncryptionAvailable: () => false };

const yaml = `name: snow
description: ServiceNow, read only
owner: "@lauPhilip"
environment: sandbox
status: draft
run: { command: node, args: [server.js] }
hosts: ["\${SN_INSTANCE}.service-now.com"]
settings:
  SN_INSTANCE: { label: Instance name }
  SN_SCOPE: { label: Scope, default: useraccount }
keys:
  SN_CLIENT_ID: { label: Client ID }
  SN_CLIENT_SECRET: { label: Client secret }
secrets: [SN_TOKEN]
mint:
  SN_TOKEN: node -e "console.log(process.env.SN_CLIENT_ID + ':' + process.env.SN_CLIENT_SECRET + '@\${SN_INSTANCE}')"
check: snow_list_incidents
tools: { read: [snow_list_incidents], write: [], irreversible: [], deny: [] }
`;

function repoWith(): string {
  const repo = mkdtempSync(join(tmpdir(), "keys-"));
  cpSync("integrations", join(repo, "integrations"), { recursive: true });
  mkdirSync(join(repo, "integrations/snow"));
  writeFileSync(join(repo, "integrations/snow/connector.yaml"), yaml);
  return repo;
}

test("the vault keeps settings as text and keys encrypted, gives a connector only its own names, and saves no key without a secure store", () => {
  const file = join(mkdtempSync(join(tmpdir(), "vault-")), "connector-keys.json");
  const snow = {
    name: "snow",
    secrets: ["SN_TOKEN"],
    settings: { SN_INSTANCE: { label: "i" }, SN_SCOPE: { label: "s", default: "useraccount" } },
    keys: { SN_CLIENT_ID: { label: "c" }, SN_CLIENT_SECRET: { label: "k" } },
  };
  const vault = new Vault({ SN_CLIENT_ID: "from-env", OTHER: "never" }, file, fake);
  vault.save(snow, { SN_INSTANCE: " dev123 ", NOT_LISTED: "x" }, { SN_CLIENT_SECRET: "s3cret", NOT_LISTED: "y" });
  const raw = readFileSync(file, "utf8");
  assert.doesNotMatch(raw, /s3cret|NOT_LISTED/);
  assert.match(raw, /"SN_INSTANCE": "dev123"/);
  assert.deepEqual(vault.summary(snow), { settings: { SN_INSTANCE: "dev123", SN_SCOPE: "useraccount" }, keys: ["SN_CLIENT_SECRET"] });
  assert.deepEqual(vault.values(snow), { SN_CLIENT_ID: "from-env", SN_INSTANCE: "dev123", SN_SCOPE: "useraccount", SN_CLIENT_SECRET: "s3cret" });
  vault.save(snow, { SN_INSTANCE: "dev456" }, { SN_CLIENT_SECRET: "" });
  assert.equal(vault.values(snow).SN_CLIENT_SECRET, "s3cret", "a blank key field keeps the saved key");
  assert.throws(() => new Vault({}, file, none).save(snow, { SN_INSTANCE: "dev000" }, { SN_CLIENT_ID: "id" }), { message: NO_KEY_STORE });
  assert.equal(vault.settings(snow).SN_INSTANCE, "dev000", "settings typed with a key are kept without a secure store");
  assert.doesNotMatch(readFileSync(file, "utf8"), /"id"/);
  new Vault({}, file, none).save(snow, { SN_INSTANCE: "dev789" }, {});
  assert.equal(vault.settings(snow).SN_INSTANCE, "dev789", "settings save without a secure store");
  vault.forget("snow");
  assert.deepEqual(vault.summary(snow), { settings: { SN_SCOPE: "useraccount" }, keys: [] });
});

test("a connector starts with its settings and a token minted from saved keys, and the proxy lets it reach only its own instance", () => {
  const repo = repoWith();
  const vault = new Vault({}, join(repo, "home/connector-keys.json"), fake);
  const snow = {
    name: "snow",
    secrets: ["SN_TOKEN"],
    settings: { SN_INSTANCE: { label: "i" } },
    keys: { SN_CLIENT_ID: { label: "c" }, SN_CLIENT_SECRET: { label: "k" } },
  };
  assert.deepEqual(connectorHosts(repo, vault)("snow"), [], "no instance yet, so no host is open");
  assert.deepEqual(projectServers(repo, { connectors: ["snow"] }, vault)[0]?.env, [], "an unfilled mint gives no secrets");
  vault.save(snow, { SN_INSTANCE: "dev123" }, { SN_CLIENT_ID: "id", SN_CLIENT_SECRET: "pw" });
  assert.deepEqual(connectorHosts(repo, vault)("snow"), ["dev123.service-now.com"]);
  const [server] = projectServers(repo, { connectors: ["snow"] }, vault);
  assert.deepEqual(server?.env, [
    { name: "SN_INSTANCE", value: "dev123" },
    { name: "SN_SCOPE", value: "useraccount" },
    { name: "SN_TOKEN", value: "id:pw@dev123" },
  ]);
  assert.ok(!server?.env.some((e) => e.name === "SN_CLIENT_SECRET"), "the connector never gets the client secret");
  const yamlPath = join(repo, "integrations/snow/connector.yaml");
  writeFileSync(join(repo, "rotate.cjs"), "console.log(JSON.stringify({ value: 'v', keys: { SN_CLIENT_SECRET: 'rotated', SN_OTHER: 'no' } }))");
  writeFileSync(yamlPath, readFileSync(yamlPath, "utf8").replace(/ {2}SN_TOKEN: node .*\n/, "  SN_TOKEN: node rotate.cjs\n"));
  projectServers(repo, { connectors: ["snow"] }, vault);
  assert.deepEqual(vault.summary(snow).keys, ["SN_CLIENT_ID", "SN_CLIENT_SECRET"], "only listed keys are saved");
  assert.equal(vault.values(snow).SN_CLIENT_SECRET, "rotated", "a rotated key a mint hands back is saved encrypted");
  assert.deepEqual(
    secretNames(repo).filter((n) => n.startsWith("SN_")),
    ["SN_TOKEN", "SN_CLIENT_ID", "SN_CLIENT_SECRET"],
  );
});

test("the Store's Connect form saves through connector.save, logs connector.connected without values, and refuses unknown connectors", () => {
  const repo = repoWith();
  const vault = new Vault({}, join(repo, "home/connector-keys.json"), fake);
  const handlers: Record<string, Handler> = {};
  const logged: object[] = [];
  registerProjectConnector(
    { on: (type: string, h: Handler) => (handlers[type] = h) } as unknown as Hub,
    repo,
    (s, type, data, who) => logged.push(event(s, type, data, who)),
    vault,
  );
  const replies: { type: string; data: unknown }[] = [];
  handlers["connector.save"]!(
    { type: "connector.save", data: { connector: "snow", settings: { SN_INSTANCE: "dev123" }, keys: { SN_CLIENT_SECRET: "pw" } } },
    (e) => replies.push(e),
  );
  handlers["connector.save"]!({ type: "connector.save", data: { connector: "../etc", settings: {} } }, (e) => replies.push(e));
  handlers["connector.keys"]!({ type: "connector.keys" }, (e) => replies.push(e));
  assert.deepEqual((replies[0]?.data as Record<string, unknown>).snow, {
    settings: { SN_INSTANCE: "dev123", SN_SCOPE: "useraccount" },
    keys: ["SN_CLIENT_SECRET"],
  });
  assert.deepEqual(replies[1], { type: "error", data: 'no connector module "../etc"' });
  assert.ok(
    ["economic", "snow"].every((n) => n in (replies[2]?.data as object)),
    "every connector module gets a summary",
  );
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(valid(logged[0]), JSON.stringify(valid.errors));
  assert.equal((logged[0] as { type: string }).type, "connector.connected");
  assert.doesNotMatch(JSON.stringify(logged), /pw|dev123/);
});

function fakeConnector(dir: string, tool: string): string {
  const sdk = pathToFileURL(resolve("node_modules/@modelcontextprotocol/sdk/dist/esm")).href;
  const file = join(dir, "fake-connector.mjs");
  writeFileSync(
    file,
    `import { Server } from "${sdk}/server/index.js";
import { StdioServerTransport } from "${sdk}/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "${sdk}/types.js";
const server = new Server({ name: "fake", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [{ name: "${tool}", inputSchema: { type: "object" } }] }));
server.setRequestHandler(CallToolRequestSchema, () => process.env.SAP_HOST
  ? { content: [{ type: "text", text: "orders from " + process.env.SAP_HOST }] }
  : { content: [{ type: "text", text: "set SAP_HOST" }], isError: true });
await server.connect(new StdioServerTransport());
`,
  );
  return file;
}

test("Test connection starts the connector with its saved settings and calls its check tool, and says why when it cannot", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fake-connector-"));
  const server = {
    name: "sap",
    command: process.execPath,
    args: [fakeConnector(dir, "sap_list_orders")],
    env: [{ name: "SAP_HOST", value: "s4.test.example" }],
  };
  assert.deepEqual(await testConnector(server, "sap_list_orders", dir), { ok: true, text: "orders from s4.test.example" });
  assert.deepEqual(await testConnector({ ...server, env: [] }, "sap_list_orders", dir), { ok: false, text: "set SAP_HOST" });
  const gone = await testConnector({ ...server, args: [join(dir, "missing.mjs")] }, "sap_list_orders", dir, 10_000);
  assert.equal(gone.ok, false);
  assert.match(gone.text, /could not start the connector/);
});
