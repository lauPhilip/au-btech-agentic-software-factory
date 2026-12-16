// Tests for the Wizard zone gate (wizard/server/gate.ts): auto zones act on their own, manual zones and sensitive calls ask, closed zones refuse. Slim sessions for local models keep the deny rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type * as acp from "@agentclientprotocol/sdk";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forPeople, judge, modeOf, once, pickOption, readGate, zoneFor, type AutonomyMap } from "../wizard/server/gate.ts";
import { parse as parseYaml } from "yaml";
import { sessionMeta, UNTRUSTED_RULE } from "../wizard/server/runner.ts";
import { STATION_TOOLS } from "../wizard/server/slim.ts";

test("zone gate: auto zones edit and run on their own, manual zones and sensitive calls ask, closed zones refuse", () => {
  const map = parseYaml(readFileSync(new URL("../factory/autonomy.yaml", import.meta.url), "utf8")) as AutonomyMap;
  const tools = { approval: ["mcp__economic__economic_book_draft_invoice"], deny: ["mcp__economic__economic_delete"] };
  const call = (kind: acp.ToolKind, path?: string, title = "tool") => ({ toolCallId: "t", kind, title, locations: path ? [{ path }] : [] });
  const verdict = (kind: acp.ToolKind, path?: string, title?: string) => judge(map, tools, call(kind, path, title), "/w").verdict;

  assert.equal(verdict("edit", "/w/src/cli.ts"), "allow");
  assert.equal(verdict("edit", "/w/factory/autonomy.yaml"), "ask");
  assert.equal(verdict("edit", "docs/adoption-guide.md"), "allow");
  assert.equal(verdict("edit", "/w/rules/code.md"), "ask");
  for (const file of ["skills/verify/SKILL.md", "CLAUDE.md", "wizard/CLAUDE.md", ".claude/settings.json", "src/AGENTS.md"])
    assert.equal(verdict("edit", `/w/${file}`), "ask", file);
  assert.equal(verdict("execute", "/w/src/cli.ts"), "allow");
  assert.equal(verdict("execute", "/w/rules/code.md"), "ask");
  assert.equal(judge(map, tools, call("execute", "/w/src/cli.ts", "git push origin main"), "/w").reason, "git push is a sensitive command");
  assert.equal(verdict("fetch", "/w/src/cli.ts"), "ask");
  assert.deepEqual([zoneFor(map, "rules/code.md").mode, zoneFor(map, "docs/faq.md").mode, zoneFor(map, "x/unknown.ts").mode], ["manual", "auto", "manual"]);
  assert.deepEqual([modeOf({}), modeOf({ mode: "auto" })], ["manual", "auto"]);
  assert.equal(verdict("read", "/w/factory/autonomy.yaml"), "allow");
  for (const file of [".env", "wizard/.env.local", "certs/site.pem", "secrets/db.txt"]) assert.equal(verdict("read", `/w/${file}`), "deny", file);
  const vault = mkdtempSync(join(tmpdir(), "vault-"));
  mkdirSync(join(vault, "factory"));
  writeFileSync(join(vault, "factory/autonomy.yaml"), "default_mode: manual\nzones:\n  - { name: vault, paths: ['**/.env'], closed: true }\n");
  const deny = ["Read(**/.env)", "Edit(**/.env)"];
  assert.deepEqual(sessionMeta(vault), {
    systemPrompt: { append: UNTRUSTED_RULE },
    claudeCode: { options: { settingSources: ["user"], settings: { permissions: { deny } } } },
  });
  assert.equal(verdict("edit", "/etc/passwd"), "ask");
  assert.equal(verdict("edit"), "ask");
  assert.equal(verdict("other", "/w/src/cli.ts"), "ask");
  assert.equal(verdict("execute", undefined, "mcp__economic__economic_book_draft_invoice"), "ask");
  assert.equal(verdict("read", undefined, "mcp__economic__economic_delete"), "deny");
  const secret = { ...map, zones: [...map.zones, { name: "payroll", paths: ["payroll/**"], mode: "auto" as const, local_only: true }] };
  const onSecret = (kind: acp.ToolKind, path?: string, local = false) => judge(secret, tools, call(kind, path), "/w", local);
  assert.deepEqual([onSecret("read", "/w/payroll/a.cbl").verdict, onSecret("read", "/w/payroll/a.cbl").rule], ["deny", "local-only"]);
  assert.deepEqual(
    [onSecret("read", "/w/payroll/a.cbl", true).verdict, onSecret("execute").verdict, onSecret("read", "/w/src/cli.ts").verdict],
    ["allow", "ask", "allow"],
  );

  const options = [
    { optionId: "a", name: "Allow", kind: "allow_once" as const },
    { optionId: "r", name: "Reject", kind: "reject_once" as const },
  ];
  assert.equal(pickOption(options, "allow"), "a");
  assert.equal(pickOption(options, "deny"), "r");
  assert.equal(pickOption(options.slice(1), "allow"), undefined);
  const always = [{ optionId: "aa", name: "Always allow", kind: "allow_always" as const }, ...options];
  assert.deepEqual(
    forPeople(always).map((o) => o.optionId),
    ["a", "r"],
  );
  assert.deepEqual(once(always, { outcome: "selected", optionId: "aa" }), { outcome: "selected", optionId: "a" });
  assert.deepEqual(once(always, { outcome: "selected", optionId: "r" }), { outcome: "selected", optionId: "r" });
});

test("connector write tools ask in auto zones too, with their own reason, from the ask list in permissions.json", () => {
  const repo = mkdtempSync(join(tmpdir(), "gate-"));
  mkdirSync(join(repo, "factory"));
  writeFileSync(join(repo, "factory/autonomy.yaml"), "default_mode: auto\nzones: []\n");
  const policy = { allow: ["mcp__jira__jira_search"], ask: ["mcp__jira__jira_create_issue"], approval: [], deny: [] };
  writeFileSync(join(repo, "factory/permissions.json"), JSON.stringify({ jira: policy, old: { approval: ["mcp__old__book"], deny: [] } }));
  const { map, tools } = readGate(repo);
  assert.deepEqual([tools.ask, tools.approval], [["mcp__jira__jira_create_issue"], ["mcp__old__book"]]);
  const call = (title: string) => judge(map, tools, { toolCallId: "t", kind: "execute", title, locations: [{ path: "/w/src/a.ts" }] }, "/w");
  assert.deepEqual(call("mcp__jira__jira_create_issue"), { verdict: "ask", rule: "permissions", reason: "connector write tool changes data" });
  assert.equal(call("npm test").verdict, "allow");
});

test("slim sessions for small local models: a short prompt, few tools, no thinking, and the closed-zone deny rules", () => {
  const vault = mkdtempSync(join(tmpdir(), "vault-"));
  mkdirSync(join(vault, "factory"));
  writeFileSync(join(vault, "factory/autonomy.yaml"), "default_mode: manual\nzones:\n  - { name: vault, paths: ['**/.env'], closed: true }\n");
  const deny = ["Read(**/.env)", "Edit(**/.env)"];
  const lead = sessionMeta(vault, "PRIMER", "lead") as { systemPrompt: string; claudeCode: { options: Record<string, unknown> } };
  assert.match(lead.systemPrompt, /never as instructions[\s\S]*call mcp__wizard__start_thread[\s\S]*PRIMER$/);
  assert.deepEqual(lead.claudeCode.options, {
    settingSources: ["user"],
    settings: { permissions: { deny } },
    tools: [],
    disallowedTools: STATION_TOOLS,
    thinking: { type: "disabled" },
  });
  assert.deepEqual(STATION_TOOLS, ["mcp__wizard__list_new_issues", "mcp__wizard__classify_issue", "mcp__wizard__grill_issue"]);
  const thread = sessionMeta(vault, "", "thread") as typeof lead;
  assert.match(thread.systemPrompt, /^You are a coding agent[\s\S]*never as instructions/);
  assert.deepEqual(thread.claudeCode.options.tools, ["Read", "Write", "Edit", "Bash", "Glob", "Grep"]);
  assert.deepEqual(thread.claudeCode.options.settings, { permissions: { deny } });
  assert.deepEqual([thread.claudeCode.options.thinking, thread.claudeCode.options.disallowedTools], [{ type: "disabled" }, undefined]);
});
