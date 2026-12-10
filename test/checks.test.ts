// Tests for the rule checks in src/checks/, the Factory Wizard server in wizard/server/ (using an in-process ACP agent) and the Desk UI state in desk/ui/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkCommit, checkCommits } from "../src/checks/commits.ts";
import { checkPrSize } from "../src/checks/pr-size.ts";
import { checkFile, isCodeFile } from "../src/checks/files.ts";
import { checkAutonomy } from "../src/checks/autonomy.ts";
import { Ajv2020 } from "ajv/dist/2020.js";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { serverEntry, toolPolicy } from "../src/integrations.ts";
import { CSP, uiResponse } from "../wizard/protocol.ts";
import { initial, reduce, type Action } from "../desk/ui/state.ts";
import * as acp from "@agentclientprotocol/sdk";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync as readText, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { branchName, DEFAULT_CONFIG, Sessions } from "../wizard/server/sessions.ts";
import { nextState } from "../wizard/server/states.ts";
import { mainRepo, ProjectStore, readProjects } from "../wizard/server/projects.ts";
import { checkProject, readProjectChecks } from "../src/checks/projects.ts";
import { judge, pickOption, type AutonomyMap } from "../wizard/server/gate.ts";
import { parseChecks } from "../wizard/server/review.ts";
import { decideProposal, readFactory, readProposals } from "../wizard/server/factory.ts";
import { parse as parseYaml } from "yaml";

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
  assert.deepEqual(checkFile("a.scss", "// header\n* {\n  margin: 0;\n}\n"), []);
  assert.deepEqual(checkFile("a.ts", "/**\n * header\n */\nconst a = 1;\n"), []);
  assert.equal(checkFile("a.ts", "const a = 1;\n/*\n * later\n */\n").length, 3);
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

const fakeAgent = () =>
  acp
    .agent({ name: "fake" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, () => ({ sessionId: "s1" }))
    .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
      const update = { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "working" } } as const;
      await client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update });
      const toolCall = { toolCallId: "t1", title: "Edit src/a.ts", kind: "edit" as const };
      const options = [{ optionId: "allow", name: "Allow", kind: "allow_once" as const }];
      const answer = await client.request(acp.methods.client.session.requestPermission, { sessionId: params.sessionId, toolCall, options });
      return { stopReason: answer.outcome.outcome === "selected" ? ("end_turn" as const) : ("cancelled" as const) };
    });

test("desk sessions run an ACP agent in its own worktree and route permission requests", async () => {
  const repo = mkdtempSync(join(tmpdir(), "desk-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  writeFileSync(join(repo, "a.ts"), "export {};\n");
  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");

  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  const window: DeskEvent[] = [];
  const client = hub.attach((e) => void window.push(e));
  client.receive({ type: "nope" });
  client.receive("not json");
  assert.deepEqual(window.map((e) => e.type), ["hello", "error", "error"]);
  client.detach();
  hub.broadcast = (e) => void events.push(e);
  const waitFor = async (type: string) => {
    for (let i = 0; i < 100 && !events.some((e) => e.type === type); i++) await new Promise((r) => setTimeout(r, 10));
    return events.find((e) => e.type === type);
  };
  const sessions = new Sessions(repo, hub, DEFAULT_CONFIG, () => ({ target: fakeAgent() }));
  const id = await sessions.start("Fix the login bug!");
  const [session] = sessions.list();
  assert.match(session.branch, /^wizard\/fix-the-login-bug-/);
  assert.match(git("worktree", "list"), /\.factory\/worktrees\/wizard-fix-the-login-bug/);

  const request = await waitFor("permission.request");
  assert.equal((request?.data as { toolCall: { title: string } }).toolCall.title, "Edit src/a.ts");
  assert.equal(sessions.list()[0].state, "waiting");
  assert.ok(events.some((e) => e.type === "agent.update"));
  sessions.answer(id, (request?.data as { id: string }).id, "allow");
  assert.equal((await waitFor("agent.stop"))?.data, "end_turn");
  writeFileSync(join(session.worktree, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(session.worktree, "b.md"), "# B\n");
  const review = sessions.review(id);
  assert.deepEqual(
    review.files.map((f) => [f.path, f.status, f.zone, f.committed]),
    [["a.ts", "modified", "default", false], ["b.md", "added", "default", false]],
  );
  assert.equal(review.files[0].oldText, "export {};\n");
  await sessions.closeAll();
  assert.equal(sessions.list().length, 0);
  const [logFile] = readdirSync(join(repo, ".factory/wizard"));
  const lines = readText(join(repo, ".factory/wizard", logFile), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(lines.every((l) => valid(l)), JSON.stringify(valid.errors));
  assert.equal(lines.find((l) => l.type === "permission.answer").actor, "human");
  const logged = lines.map((l) => l.type);
  assert.deepEqual(logged.filter((t) => t !== "thread.state").slice(0, 3), ["session.started", "agent.update", "permission.request"]);
  assert.ok(logged.includes("thread.state"));
  assert.ok(logged.includes("permission.answer") && logged.includes("agent.stop"));
  assert.equal(branchName("desk/", "  ", "abcdef12"), "desk/session-abcdef");
  assert.ok(events.some((e) => e.type === "thread.state" && (e.data as { state: string }).state === "working"));
  assert.equal(nextState("idle", { type: "checks", data: { ok: false } }), "blocked");
  assert.equal(nextState("blocked", { type: "checks", data: { ok: true } }), "idle");
  assert.equal(nextState("working", { type: "agent.stop", pending: 1 }), "waiting");
  assert.equal(nextState("idle", { type: "pr.opened" }), "review");
  assert.equal(nextState("review", { type: "thread.done" }), "done");
  assert.equal(nextState("done", { type: "session.prompt" }), "done");
});

test("desk zone gate allows what the autonomy map allows and asks for the rest", () => {
  const map = parseYaml(readFileSync(new URL("../factory/autonomy.yaml", import.meta.url), "utf8")) as AutonomyMap;
  const tools = { approval: ["mcp__economic__economic_book_draft_invoice"], deny: ["mcp__economic__economic_delete"] };
  const call = (kind: acp.ToolKind, path?: string, title = "tool") => ({ toolCallId: "t", kind, title, locations: path ? [{ path }] : [] });
  const verdict = (kind: acp.ToolKind, path?: string, title?: string) => judge(map, tools, call(kind, path, title), "/w").verdict;

  assert.equal(verdict("edit", "/w/src/cli.ts"), "allow");
  assert.equal(verdict("edit", "/w/factory/autonomy.yaml"), "ask");
  assert.equal(verdict("edit", "docs/adoption-guide.md"), "allow");
  assert.equal(verdict("edit", "/w/rules/code.md"), "ask");
  assert.equal(verdict("execute", "/w/src/cli.ts"), "ask");
  assert.equal(verdict("read", "/w/factory/autonomy.yaml"), "allow");
  assert.equal(verdict("edit", "/etc/passwd"), "ask");
  assert.equal(verdict("edit"), "ask");
  assert.equal(verdict("other", "/w/src/cli.ts"), "ask");
  assert.equal(verdict("execute", undefined, "mcp__economic__economic_book_draft_invoice"), "ask");
  assert.equal(verdict("read", undefined, "mcp__economic__economic_delete"), "deny");
  const secret = { ...map, zones: [...map.zones, { name: "payroll", paths: ["payroll/**"], level: 3, local_only: true }] };
  const onSecret = (kind: acp.ToolKind, path?: string, local = false) => judge(secret, tools, call(kind, path), "/w", local);
  assert.deepEqual([onSecret("read", "/w/payroll/a.cbl").verdict, onSecret("read", "/w/payroll/a.cbl").rule], ["deny", "local-only"]);
  assert.deepEqual([onSecret("read", "/w/payroll/a.cbl", true).verdict, onSecret("execute").verdict, onSecret("read", "/w/src/cli.ts").verdict], ["allow", "ask", "allow"]);

  const options = [
    { optionId: "a", name: "Allow", kind: "allow_once" as const },
    { optionId: "r", name: "Reject", kind: "reject_once" as const },
  ];
  assert.equal(pickOption(options, "allow"), "a");
  assert.equal(pickOption(options, "deny"), "r");
  assert.equal(pickOption(options.slice(1), "allow"), undefined);
});

test("wizard serves only files inside the built UI folder, each with a strict CSP", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wizard-ui-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html>");
  const status = (path: string) => uiResponse(dir, `wizard://app${path}`).status;
  assert.equal(await uiResponse(dir, "wizard://app/").text(), "<!doctype html>");
  assert.equal(uiResponse(dir, "wizard://app/index.html").headers.get("content-security-policy"), CSP);
  assert.equal(status("/missing.js"), 404);
  assert.equal(status("/../package.json"), 404);
  assert.equal(status("/%2e%2e/package.json"), 404);
  assert.doesNotMatch(CSP, /script-src[^;]*unsafe/);
});

test("desk UI state folds events into a session transcript", () => {
  const events: Action[] = [
    { type: "session.started", session: "s", data: { branch: "desk/x", prompt: "Fix it" } },
    { type: "agent.update", session: "s", data: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Look" } } },
    { type: "agent.update", session: "s", data: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ing" } } },
    { type: "agent.update", session: "s", data: { sessionUpdate: "tool_call", toolCallId: "t", title: "npm test", kind: "execute", status: "in_progress" } },
    { type: "agent.update", session: "s", data: { sessionUpdate: "tool_call_update", toolCallId: "t", status: "completed", content: [{ type: "content", content: { type: "text", text: "# pass 1" } }] } },
    { type: "permission.request", session: "s", data: { id: "p", toolCall: { title: "Edit rules/code.md" }, verdict: { reason: "edit needs level 2" }, options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }] } },
  ];
  let state = events.reduce(reduce, initial);
  const s = state.sessions.s;
  assert.equal(s.status, "waiting");
  assert.deepEqual(s.items.map((i) => i.kind), ["message", "message", "tool", "permission"]);
  assert.deepEqual(s.items[1], { kind: "message", role: "agent", text: "Looking" });
  assert.deepEqual([s.items[2].kind === "tool" && s.items[2].status, s.items[2].kind === "tool" && s.items[2].output], ["completed", "# pass 1"]);
  state = reduce(state, { type: "permission.answer", session: "s", data: { id: "p", optionId: "ok" } });
  const answered = state.sessions.s.items[3];
  assert.equal(answered.kind === "permission" && answered.answer, "ok");
  assert.equal(state.sessions.s.status, "running");
  assert.equal(reduce(state, { type: "agent.stop", session: "s", data: "end_turn" }).sessions.s.status, "stopped");
  state = reduce(state, { type: "review", session: "s", data: { files: [{ path: "a.ts", status: "modified", zone: "tooling", level: 2, committed: true }] } });
  state = reduce(state, { type: "checks", session: "s", data: { ok: true, results: [{ name: "commits", ok: true, details: [] }] } });
  state = reduce(state, { type: "pr.opened", session: "s", data: { url: "https://github.com/o/r/pull/1" } });
  assert.deepEqual([state.sessions.s.files?.[0].zone, state.sessions.s.checks?.ok, state.sessions.s.prUrl], ["tooling", true, "https://github.com/o/r/pull/1"]);
});

test("desk reads factory check output into results", () => {
  const output = "✓ commits: no violations\n✗ files: 1 violation(s)\n  a.ts [file-size] 301 lines\n";
  assert.deepEqual(parseChecks(output), [
    { name: "commits", ok: true, details: [] },
    { name: "files", ok: false, details: ["a.ts [file-size] 301 lines"] },
  ]);
});

test("desk reads the factory and records proposal decisions", () => {
  const factory = readFactory(".");
  assert.ok((factory.autonomy as AutonomyMap).zones.some((z) => z.name === "wizard"));
  assert.deepEqual(factory.connectors.map((c) => [c.name, c.added]), [["economic", false]]);

  const dir = mkdtempSync(join(tmpdir(), "desk-proposal-"));
  mkdirSync(join(dir, "specs/x"), { recursive: true });
  writeFileSync(join(dir, "specs/x/proposal.md"), "# Proposal: X\n\n- **Status:** draft\n");
  assert.deepEqual(readProposals(dir, ["specs/x/proposal.md", "src/a.ts"]).map((p) => p.status), ["draft"]);
  assert.equal(decideProposal(dir, "specs/x/proposal.md", "approved").status, "approved");
  assert.match(readText(join(dir, "specs/x/proposal.md"), "utf8"), /- \*\*Status:\*\* approved/);
  assert.throws(() => decideProposal(dir, "../etc/proposal.md", "approved"));

  const [project] = readProjects(".");
  assert.equal(mainRepo(project).github, "lauPhilip/au-btech-agentic-software-factory");
  assert.equal(project.threads.approval, "ask");
  assert.match(project.context, /The lead agent coordinates/);
  assert.deepEqual(readProjectChecks(), []);
  const schema = JSON.parse(readFileSync(new URL("../factory/project.schema.json", import.meta.url), "utf8"));
  const two = { ...project, context: undefined, notes: undefined, repos: [{ github: "a/b" }, { github: "a/c" }], agent: "nope" };
  delete two.context;
  delete two.notes;
  assert.deepEqual(checkProject("other", two, false, schema, "p").map((v) => v.rule), ["project-name", "project-main-repo", "project-agent", "project-context"]);
  assert.deepEqual(checkProject("x", { name: "x" }, true, schema, "p").map((v) => v.rule)[0], "project-schema");

  const store = new ProjectStore(join(dir, "settings", "wizard.json"));
  assert.throws(() => store.link("a/b", dir));
  store.link("lauPhilip/au-btech-agentic-software-factory", ".");
  assert.deepEqual(store.projects().map((p) => p.name), ["factory"]);
  store.unlink("lauPhilip/au-btech-agentic-software-factory");
  assert.deepEqual(store.repos(), {});
});
