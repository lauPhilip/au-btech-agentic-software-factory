// Tests for connector modules in integrations/: the schema check, tool classes, the contract check against a fake connector,
// the host proxy (git included), new connectors from a template, how a connector becomes an MCP server and a tool policy, adding connectors to a Wizard
// project, the store's search, shelves and saved keys, and the e-conomic connector against recorded answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { newIntegration, serverEntry, toolPolicy } from "../src/integrations.ts";
import { checkContract, compareTools } from "../src/checks/contract.ts";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { connectorHosts, projectServers, registerProjectConnector, secretNames, setConnector } from "../wizard/server/connectors.ts";
import type { Handler, Hub } from "../wizard/server/hub.ts";
import { event } from "../wizard/server/log.ts";
import { Ajv2020 } from "ajv/dist/2020.js";
import { counts, filterConnectors } from "../wizard/ui/store.ts";
import { AGENT, allowed, startProxy } from "../wizard/server/proxy.ts";
import { request } from "node:http";
import { createServer as tcpServer } from "node:net";
import { spawn } from "node:child_process";
import { initial, reduce } from "../wizard/ui/state.ts";
import { BASE, itemPath, listPath, makeClient, slim, tokensFrom, type Fetch } from "../integrations/economic/src/api.mts";
import { READ_TOOLS, createServer as createEconomic } from "../integrations/economic/src/tools.mts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CLI } from "./cli-repo.ts";

const schema = JSON.parse(readFileSync(new URL("../integrations/connector.schema.json", import.meta.url), "utf8"));

test("connector modules are validated and each tool sits in one class", () => {
  const economic = loadConnector("economic");
  assert.deepEqual(checkConnector(economic, schema, "economic"), []);
  const twice = { ...economic, tools: { ...economic.tools, deny: ["economic_list_customers"] } };
  assert.deepEqual(checkConnector(twice, schema, "economic").map((v) => v.rule), ["connector-tool-class"]);
  assert.deepEqual(checkConnector({ ...economic, environment: "production" }, schema, "economic").map((v) => v.rule), ["connector-schema"]);
  assert.equal(economic.status, "draft");
  assert.deepEqual(checkConnector({ ...economic, hosts: ["https://example.com"] }, schema, "economic").map((v) => v.rule), ["connector-schema"]);
  assert.deepEqual(checkConnector({ ...economic, hosts: ["*.example.com"] }, schema, "economic"), []);
  const reviewed = { ...economic, status: "reviewed" };
  assert.deepEqual(checkConnector(reviewed, schema, "economic").map((v) => v.rule), ["connector-long-lived-secret", "connector-long-lived-secret"]);
  const mint = Object.fromEntries(economic.secrets.map((n) => [n, `./mint ${n}`]));
  assert.deepEqual(checkConnector({ ...reviewed, mint }, schema, "economic"), []);
  assert.deepEqual(checkConnector({ ...economic, mint: { OTHER_TOKEN: "./mint" } }, schema, "economic").map((v) => v.rule), ["connector-mint"]);
});

test("a connector becomes a pinned MCP server and a tool policy", () => {
  const economic = loadConnector("economic");
  assert.deepEqual(serverEntry(economic).args, ["tsx", "integrations/economic/src/server.mts"]);
  assert.equal(serverEntry(economic).env.ECONOMIC_APP_SECRET_TOKEN, "${ECONOMIC_APP_SECRET_TOKEN}");
  assert.ok(toolPolicy(economic).allow.includes("mcp__economic__economic_list_customers"));
  const policy = toolPolicy({ ...economic, tools: { ...economic.tools, irreversible: ["economic_book_draft_invoice"], deny: ["economic_request"] } });
  assert.ok(policy.approval.includes("mcp__economic__economic_book_draft_invoice"));
  assert.deepEqual(policy.deny, ["mcp__economic__economic_request"]);
});

test("the contract check compares the tools a connector offers with connector.yaml", async () => {
  const fake = {
    ...loadConnector("economic"),
    name: "fake",
    run: { command: process.execPath, args: ["--import", "tsx", fileURLToPath(new URL("fixtures/fake-connector.ts", import.meta.url))] },
    tools: { read: ["fake_list"], write: ["fake_create"], irreversible: [], deny: [] },
  };
  assert.deepEqual(await checkContract(fake, "fake"), []);
  const drifted = { ...fake, tools: { ...fake.tools, write: ["fake_delete"] } };
  assert.deepEqual((await checkContract(drifted, "fake")).map((v) => v.detail), [
    'tool "fake_create" is offered but not in connector.yaml',
    'tool "fake_delete" is in connector.yaml but not offered',
  ]);
  assert.equal(compareTools(fake, [], "fake").length, 2);
  const broken = await checkContract({ ...fake, run: { command: "no-such-command-here", args: [] } }, "fake");
  assert.match(broken[0].detail, /could not start/);
  const quits = await checkContract({ ...fake, run: { command: process.execPath, args: ["-e", "console.error('no token'); process.exit(1)"] } }, "fake");
  assert.match(quits[0].detail, /it said: no token/);
});

test("feature: factory integrations verify passes for e-conomic and a matching connector, and fails on drift", () => {
  const repo = mkdtempSync(join(tmpdir(), "verify-"));
  mkdirSync(join(repo, "integrations/fake"), { recursive: true });
  cpSync("integrations/connector.schema.json", join(repo, "integrations/connector.schema.json"));
  const fixture = resolve("test/fixtures/fake-connector.ts");
  const tsx = import.meta.resolve("tsx");
  const fake = { ...loadConnector("economic"), name: "fake", run: { command: process.execPath, args: ["--import", tsx, fixture] } };
  const write = (write: string[]) => writeFileSync(join(repo, "integrations/fake/connector.yaml"), stringify({ ...fake, tools: { read: ["fake_list"], write, irreversible: [], deny: [] } }));
  const verify = () => execFileSync(process.execPath, [CLI, "integrations", "verify", "fake"], { cwd: repo, encoding: "utf8", stdio: "pipe" });
  write(["fake_create"]);
  assert.match(verify(), /✓ contract fake: no violations/);
  write([]);
  assert.throws(verify, /tool "fake_create" is offered but not in connector.yaml/);
  const real = execFileSync(process.execPath, [CLI, "integrations", "verify", "economic"], { encoding: "utf8", stdio: "pipe" });
  assert.match(real, /✓ contract economic: no violations/);
});

test("feature: a project lists its connectors, the project check knows them, and each becomes an MCP server", () => {
  const repo = mkdtempSync(join(tmpdir(), "connectors-"));
  cpSync("integrations", join(repo, "integrations"), { recursive: true });
  cpSync("factory/projects", join(repo, "factory/projects"), { recursive: true });
  cpSync("factory/project.schema.json", join(repo, "factory/project.schema.json"));
  cpSync("AGENTS.md", join(repo, "AGENTS.md"));
  const check = () => execFileSync(process.execPath, [CLI, "check", "projects"], { cwd: repo, encoding: "utf8", stdio: "pipe" });
  assert.deepEqual(setConnector(repo, "factory", "economic", true), ["economic"]);
  assert.match(check(), /✓ projects: no violations/);
  const yaml = readFileSync(join(repo, "factory/projects/factory/project.yaml"), "utf8");
  assert.match(yaml, /^# Factory Wizard project/);
  assert.match(yaml, /connectors:\n {2}- economic/);
  const policy = JSON.parse(readFileSync(join(repo, "factory/permissions.json"), "utf8"));
  assert.deepEqual([policy.economic.allow.length, policy.economic.deny], [15, []]);
  const [server] = projectServers(repo, { connectors: ["economic", "gone"] }, { ECONOMIC_APP_SECRET_TOKEN: "demo" });
  assert.deepEqual([server.name, server.env], ["economic", [{ name: "ECONOMIC_APP_SECRET_TOKEN", value: "demo" }]]);
  const yamlPath = join(repo, "integrations/economic/connector.yaml");
  writeFileSync(yamlPath, `${readFileSync(yamlPath, "utf8")}mint:\n  ECONOMIC_AGREEMENT_GRANT_TOKEN: node -e "console.log('minted')"\n`);
  const [minted] = projectServers(repo, { connectors: ["economic"] }, { ECONOMIC_APP_SECRET_TOKEN: "demo", ECONOMIC_AGREEMENT_GRANT_TOKEN: "long-lived" });
  assert.deepEqual(minted.env, [{ name: "ECONOMIC_APP_SECRET_TOKEN", value: "demo" }, { name: "ECONOMIC_AGREEMENT_GRANT_TOKEN", value: "minted" }]);
  writeFileSync(join(repo, "factory/delivery.yaml"), "version: 1\nenvironments:\n  - { name: prod, deploy: x, smoke: x, rollback: x, secrets: [DEPLOY_TOKEN, ECONOMIC_APP_SECRET_TOKEN] }\n");
  assert.deepEqual(secretNames(repo).filter((n) => /^(ECONOMIC|SIGNALS|DEPLOY)_/.test(n)), ["ECONOMIC_APP_SECRET_TOKEN", "ECONOMIC_AGREEMENT_GRANT_TOKEN", "SIGNALS_TOKEN", "DEPLOY_TOKEN"]);
  assert.throws(() => setConnector(repo, "factory", "sap", true), /no connector module/);
  const file = join(repo, "factory/projects/factory/project.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace("- economic", "- sap"));
  assert.throws(check, /\[project-connector\] connector "sap" has no module in integrations\//);
  assert.deepEqual(setConnector(repo, "factory", "sap", false), []);
  assert.doesNotMatch(readFileSync(join(repo, "factory/projects/factory/project.yaml"), "utf8"), /connectors/);

  const handlers: Record<string, Handler> = {};
  const logged: object[] = [];
  registerProjectConnector({ on: (type: string, h: Handler) => (handlers[type] = h) } as unknown as Hub, repo, (s, type, data, who) => logged.push(event(s, type, data, who)));
  const replies: unknown[] = [];
  handlers["project.connector"]({ type: "project.connector", data: { name: "factory", connector: "economic", on: true } }, (e) => replies.push(e));
  handlers["project.connector"]({ type: "project.connector", data: { name: "factory", connector: "sap", on: true } }, (e) => replies.push(e));
  assert.deepEqual(replies, [{ type: "project.connector", data: { name: "factory", connectors: ["economic"] } }, { type: "error", data: 'no connector module "sap"' }]);
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(valid(logged[0]), JSON.stringify(valid.errors));
  assert.deepEqual([logged.length, (logged[0] as { type: string; actor: string }).type, (logged[0] as { actor: string }).actor], [1, "connector.added", "human"]);
});

test("the store finds connectors by words, shows drafts, reviewed or added ones, and keeps a project's connectors", () => {
  const economic = { ...loadConnector("economic"), added: false };
  const sap = { ...economic, name: "sap", description: "SAP S/4HANA, read only", status: "reviewed" as const, hosts: ["my.s4hana.example.com"] };
  const list = [economic, sap];
  assert.deepEqual(filterConnectors(list, "", "All").map((c) => c.name), ["economic", "sap"]);
  assert.deepEqual(filterConnectors(list, "", "Draft").map((c) => c.name), ["economic"]);
  assert.deepEqual(filterConnectors(list, "", "Reviewed").map((c) => c.name), ["sap"]);
  assert.deepEqual(filterConnectors(list, "INVOICES accounting", "All").map((c) => c.name), ["economic"]);
  assert.deepEqual(filterConnectors(list, "s4hana", "All").map((c) => c.name), ["sap"]);
  assert.deepEqual(filterConnectors(list, "s4hana", "Draft"), []);
  assert.equal(counts(economic), "15 read · 0 write · 0 irreversible");
  assert.deepEqual(filterConnectors(list, "", "Added", ["sap"]).map((c) => c.name), ["sap"]);
  const project = { name: "factory", description: "", repos: [], threads: { approval: "ask" as const, workspace: "local" as const } };
  const state = reduce({ ...initial, projects: [project] }, { type: "project.connector", data: { name: "factory", connectors: ["economic"] } });
  assert.deepEqual(state.projects[0].connectors, ["economic"]);
  const saved = { sap: { settings: { SAP_HOST: "s4.example.com" }, keys: ["SAP_PASSWORD"] } };
  assert.deepEqual(reduce({ ...state, error: "old" }, { type: "connector.keys", data: saved }).connectorKeys, saved);
});

const connectorHostsFor = connectorHosts(".");

const tunnel = (port: number, target: string, auth?: string) =>
  new Promise<number>((done) => {
    const headers = auth ? { "proxy-authorization": `Basic ${Buffer.from(auth).toString("base64")}` } : undefined;
    request({ host: "127.0.0.1", port, method: "CONNECT", path: target, headers })
      .on("connect", (res, socket) => (socket.destroy(), done(res.statusCode ?? 0)))
      .end();
  });

test("the host proxy only opens tunnels to a connector's or the agents' own hosts and logs what it refuses", async () => {
  assert.ok(allowed("api.sap.example.com", ["*.example.com"]) && allowed("restapi.e-conomic.com", ["restapi.e-conomic.com"]));
  assert.ok(!allowed("evil.com", ["*.example.com"]) && !allowed("example.com.evil.com", ["example.com"]));
  const echo = tcpServer((s) => s.pipe(s)).listen(0, "127.0.0.1");
  await new Promise((r) => echo.once("listening", r));
  const target = `127.0.0.1:${(echo.address() as { port: number }).port}`;
  const logged: { type: string; data: unknown }[] = [];
  const proxy = await startProxy((name) => (name === "fake" ? ["127.0.0.1"] : []), (_s, type, data) => logged.push({ type, data }));
  const login = (name: string) => `${name}:${new URL(proxy.env(name)[0].value).password}`;
  try {
    assert.equal(await tunnel(proxy.port, target, login("fake")), 200);
    assert.equal(await tunnel(proxy.port, "example.com:443", login("fake")), 403);
    assert.equal(await tunnel(proxy.port, target, "fake:wrong"), 407);
    assert.equal(await tunnel(proxy.port, target), 407);
    assert.equal(await tunnel(proxy.port, "evil.example.net:443", login(AGENT)), 403);
    assert.deepEqual(logged, [{ type: "connector.blocked", data: { connector: "fake", host: "example.com" } }, { type: "agent.blocked", data: { host: "evil.example.net" } }]);
    const env = (name: string) => Object.fromEntries(proxy.env(name).map((e) => [e.name, e.value]));
    assert.deepEqual([env(AGENT).NO_PROXY, env("fake").NO_PROXY, env(AGENT).GIT_HTTP_PROXY_AUTHMETHOD], ["localhost,127.0.0.1,::1", "", "basic"]);
    const challenge = await new Promise<string | undefined>((done) =>
      request({ host: "127.0.0.1", port: proxy.port, method: "CONNECT", path: target }).on("connect", (res, socket) => (socket.destroy(), done(res.headers["proxy-authenticate"]))).end());
    assert.equal(challenge, 'Basic realm="Factory Wizard"');
  } finally {
    proxy.close();
    echo.close();
  }
});

test("feature: a connector started with the proxy settings cannot reach a host it does not list", async () => {
  const logged: unknown[] = [];
  const proxy = await startProxy(connectorHostsFor, (_s, type, data) => logged.push({ type, data }));
  try {
    const [server] = projectServers(".", { connectors: ["economic"] }, {}, proxy);
    const env = Object.fromEntries([...server.env.map((e) => [e.name, e.value]), ["PATH", process.env.PATH ?? ""]]);
    const script = "fetch('https://not-listed.example.com/').then(() => console.log('reached'), () => console.log('refused'))";
    const child = spawn(process.execPath, ["-e", script], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    await new Promise((r) => child.on("exit", r));
    assert.equal(out.trim(), "refused");
    assert.deepEqual(logged, [{ type: "connector.blocked", data: { connector: "economic", host: "not-listed.example.com" } }]);
  } finally {
    proxy.close();
  }
});

test("feature: an agent's git reaches an allowed host through the proxy with the Wizard's own settings", async () => {
  const target = tcpServer((s) => s.end()).listen(0, "127.0.0.1");
  await new Promise((r) => target.once("listening", r));
  const proxy = await startProxy(() => ["127.0.0.1"], () => {});
  try {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, GIT_TRACE_CURL: "1", GIT_TRACE_CURL_NO_DATA: "1", GIT_TERMINAL_PROMPT: "0" };
    for (const e of proxy.env(AGENT)) env[e.name] = e.value;
    env.NO_PROXY = env.no_proxy = "";
    const child = spawn("git", ["ls-remote", `https://127.0.0.1:${(target.address() as { port: number }).port}/repo.git`], { env });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    await new Promise((r) => child.on("exit", r));
    assert.match(err, /CONNECT tunnel established, response 200/);
  } finally {
    proxy.close();
    target.close();
  }
});

test("a new connector is copied from a template with its name, tool prefix and secret filled in", () => {
  const root = mkdtempSync(join(tmpdir(), "templates-"));
  cpSync("integrations", root, { recursive: true });
  assert.deepEqual(newIntegration("sap-orders", "typescript", root), []);
  const made = loadConnector("sap-orders", root);
  assert.deepEqual([made.name, made.status, made.secrets, made.tools.read], ["sap-orders", "draft", ["SAP_ORDERS_TOKEN"], ["sap_orders_list_items"]]);
  assert.deepEqual(checkConnector(made, schema, "sap-orders"), []);
  assert.match(readFileSync(join(root, "sap-orders/src/server.mts"), "utf8"), /registerTool\("sap_orders_list_items"/);
  assert.match(newIntegration("sap-orders", "typescript", root)[0], /already exists/);
  assert.match(newIntegration("SAP", "typescript", root)[0], /may only use/);
  assert.match(newIntegration("x", "cobol", root)[0], /no template "cobol"/);
});

const answers = JSON.parse(readFileSync("integrations/economic/test/answers.json", "utf8")) as Record<string, unknown>;
const recorded = (seen: { url: string; headers: Record<string, string> }[]): Fetch => async (url, init) => {
  seen.push({ url, headers: init.headers });
  const answer = answers[url.replace(BASE, "")] as { status?: number; body?: unknown } | undefined;
  if (!answer) return new Response("{}", { status: 404, statusText: "Not Found" });
  return answer.status ? new Response(JSON.stringify(answer.body), { status: answer.status }) : new Response(JSON.stringify(answer));
};

test("e-conomic client builds paths, sends the tokens and calls only its own host", async () => {
  assert.equal(listPath("/customers"), "/customers?skippages=0&pagesize=20");
  assert.equal(listPath("/customers", { page: 2, pageSize: 5000, filter: "name$like:a b" }), "/customers?skippages=2&pagesize=1000&filter=name%24like%3Aa+b");
  assert.equal(itemPath("/products", "A/1 b_c"), "/products/A_6_1_9_b_8_c");
  assert.deepEqual(tokensFrom({ ECONOMIC_APP_SECRET_TOKEN: "a" }), { app: "a", grant: "" });
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const get = makeClient({ app: "demo", grant: "demo" }, recorded(seen));
  assert.deepEqual(await get("/customers/101"), answers["/customers/101"]);
  assert.deepEqual([seen[0].headers["X-AppSecretToken"], seen[0].headers["X-AgreementGrantToken"]], ["demo", "demo"]);
  await assert.rejects(get("/customers/999"), /GET \/customers\/999: 404 E04000: Customer not found/);
  await assert.rejects(get("//evil.example.com/x"), /refusing to call https:\/\/evil.example.com/);
  await assert.rejects(makeClient({ app: "", grant: "" }, recorded(seen))("/self"), /set ECONOMIC_APP_SECRET_TOKEN/);
  assert.equal(seen.length, 2);
  assert.deepEqual(slim({ collection: [1], pagination: { skipPages: 0, pageSize: 20, results: 1 }, metaData: {} }), { items: [1], pagination: { page: 0, pageSize: 20, total: 1 } });
});

test("feature: the e-conomic connector answers over MCP with read tools only", async () => {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createEconomic(makeClient({ app: "demo", grant: "demo" }, recorded(seen))).connect(serverSide);
  const client = new Client({ name: "test", version: "0.1.0" });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name), READ_TOOLS.map((t) => t.name));
  assert.ok(tools.every((t) => t.annotations?.readOnlyHint === true));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: result.content[0].text, isError: result.isError === true };
  };
  const customers = JSON.parse((await call("economic_list_customers", { filter: "name$like:acme" })).text);
  assert.deepEqual([customers.items[0].name, customers.pagination.total, "metaData" in customers], ["Acme ApS", 1, false]);
  assert.match((await call("economic_get_product", { number: "A/1" })).text, /Consulting hour/);
  assert.match((await call("economic_get_agreement")).text, /Demo Company/);
  assert.deepEqual(await call("economic_get_customer", { number: 999 }), { text: "GET /customers/999: 404 E04000: Customer not found.", isError: true });
  assert.deepEqual(await call("economic_get_customer", { number: "101" }), { text: 'economic_get_customer needs "number" as a whole number', isError: true });
  assert.equal((await call("economic_book_draft_invoice", { number: 1 })).isError, true);
  assert.equal(seen.length, 4);
  await client.close();
});
