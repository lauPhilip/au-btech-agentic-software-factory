// Project context for the lead (src/context.ts): items are read from the project folder and context_files, and the check names files that are
// missing, outside the repo or in a closed zone, and context that breaks the 8 KB per file or 24 KB in all caps. The lead's block (wizard/server/context.ts)
// puts the brief first, a restarted lead reads the files again, and a running lead hears when the context changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONTEXT_CAP, contextProblems, FILE_CAP, kb, readContextItems } from "../src/context.ts";
import { readProjectChecks } from "../src/checks/projects.ts";
import { contextBlock, contextView, pickContext, readsSystemPrompt } from "../wizard/server/context.ts";
import { readProject } from "../wizard/server/projects.ts";
import { Leads, primer } from "../wizard/server/lead.ts";
import { Hub } from "../wizard/server/hub.ts";
import { DEFAULT_CONFIG } from "../wizard/server/sessions.ts";
import * as acp from "@agentclientprotocol/sdk";

function repo(): string {
  const ctx = mkdtempSync(join(tmpdir(), "context-"));
  mkdirSync(join(ctx, "factory/projects/p/notes"), { recursive: true });
  mkdirSync(join(ctx, "rules"));
  writeFileSync(join(ctx, "factory/autonomy.yaml"), "zones:\n  - name: secrets\n    paths: ['**/secrets/**']\n    closed: true\n");
  writeFileSync(join(ctx, "factory/projects/p/context.md"), "Brief");
  writeFileSync(join(ctx, "factory/projects/p/notes/a.md"), "Note");
  return ctx;
}

test("context items: brief, notes and context files, each with its size; missing files are left out", () => {
  const ctx = repo();
  writeFileSync(join(ctx, "rules/code.md"), "Rule");
  assert.deepEqual(
    readContextItems(ctx, "p", ["rules/code.md", "nope.md"]).map((i) => `${i.kind} ${i.name} ${i.size}`),
    ["brief context.md 5", "note notes/a.md 4", "file rules/code.md 4"],
  );
});

test("context check: missing, outside and closed files, and the per file and total caps", () => {
  const ctx = repo();
  writeFileSync(join(ctx, "rules/code.md"), "x".repeat(9000));
  const problems = contextProblems(ctx, "p", ["rules/code.md", "nope.md", "../x.md", "a/secrets/k.md"]);
  assert.deepEqual(
    problems.map((p) => p.rule),
    ["project-context-file", "project-context-file", "project-context-file", "project-context-size"],
  );
  assert.deepEqual(
    problems.map((p) => p.detail),
    ["nope.md does not exist", "../x.md is outside the repo", "a/secrets/k.md is in a closed zone", "rules/code.md is 8.8 KB; keep each file under 8 KB"],
  );
  assert.equal(CONTEXT_CAP, 3 * FILE_CAP);
  assert.equal(kb(FILE_CAP + 1536), "9.5 KB");
  for (const f of ["code", "big", "more"]) writeFileSync(join(ctx, `rules/${f}.md`), "x".repeat(FILE_CAP));
  assert.deepEqual(contextProblems(ctx, "p", ["rules/code.md", "rules/big.md"]), []);
  assert.deepEqual(
    contextProblems(ctx, "p", ["rules/code.md", "rules/big.md", "rules/more.md"]).map((p) => p.detail),
    ["the context is 24.0 KB; keep it under 24 KB in all"],
  );
});

test("the factory's own project passes the context check", () => {
  assert.deepEqual(readProjectChecks(), []);
});

test("context block: brief first, then notes, context files and my notes; the hash changes with the text; only claude-agent-acp reads the system prompt", () => {
  const block = contextBlock({
    context: "Brief\n",
    notes: [{ path: "notes/a.md", text: "Note" }],
    files: [{ path: "AGENTS.md", text: "Rules" }],
    mine: [{ path: "away.md", text: "Away" }],
  });
  assert.equal(
    block.text,
    "Brief\n\n## Notes\n\n### notes/a.md\n\nNote\n\n## Context files\n\n### AGENTS.md\n\nRules\n\n## My notes (only on this PC)\n\n### away.md\n\nAway",
  );
  assert.deepEqual(
    block.items.map((i) => `${i.kind} ${i.name} ${i.size}`),
    ["brief context.md 6", "note notes/a.md 4", "file AGENTS.md 5", "mine away.md 4"],
  );
  assert.match(block.hash, /^[0-9a-f]{4}$/);
  assert.notEqual(contextBlock({ context: "Brief 2", notes: [] }).hash, block.hash);
  assert.equal(contextBlock({ context: "", notes: [] }).text, "");
  assert.ok(readsSystemPrompt({ command: "npx", args: ["-y", "@agentclientprotocol/claude-agent-acp@0.116.0"] }));
  assert.ok(!readsSystemPrompt({ command: "npx", args: ["-y", "@agentclientprotocol/codex-acp@2.13.0"] }));
});

test("a project reads its context files, and a restarted lead's primer has the new text", () => {
  const ctx = repo();
  writeFileSync(
    join(ctx, "factory/projects/p/project.yaml"),
    "version: 1\nname: p\ndescription: P\nrepos: [{ github: a/b }]\nthreads: { approval: ask, workspace: local }\ncontext_files: [rules/code.md]\n",
  );
  writeFileSync(join(ctx, "rules/code.md"), "Small PRs");
  assert.match(
    primer(readProject(ctx, "p")),
    /Threads do not see the project context below[\s\S]*## Project context\n\nBrief\n\n## Notes[\s\S]*### rules\/code.md\n\nSmall PRs/,
  );
  writeFileSync(join(ctx, "rules/code.md"), "Tiny PRs");
  assert.match(primer(readProject(ctx, "p")), /Tiny PRs/);
});

test("the lead picks context items for a thread by name; nothing else reaches it, and unknown names are refused", () => {
  const source = {
    context: "Brief",
    notes: [{ path: "factory/projects/p/notes/release.md", text: "Release note" }],
    files: [{ path: "AGENTS.md", text: "Rules\n" }],
  };
  assert.equal(pickContext(source, undefined), "");
  assert.equal(pickContext(source, []), "");
  assert.equal(
    pickContext(source, ["AGENTS.md", "notes/release.md"]),
    "\n\n## From the project context\n\n### AGENTS.md\n\nRules\n\n### factory/projects/p/notes/release.md\n\nRelease note",
  );
  assert.throws(() => pickContext(source, ["secrets.md"]), /no context item "secrets.md"; read_context lists them/);
  assert.throws(() => pickContext(source, "AGENTS.md"), /a list of item names/);
});

test("a running lead hears once when the project context changed, and a second start while one is starting is refused", async () => {
  const ctx = repo();
  writeFileSync(
    join(ctx, "factory/projects/p/project.yaml"),
    "version: 1\nname: p\ndescription: P\nrepos: [{ github: a/b }]\nthreads: { approval: ask, workspace: local }\n",
  );
  const prompts: string[] = [];
  const agent = acp
    .agent({ name: "fake-lead" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, () => ({ sessionId: "lead" }))
    .onRequest(acp.methods.agent.session.prompt, ({ params }) => {
      prompts.push(params.prompt.map((p) => (p.type === "text" ? p.text : "")).join(""));
      return { stopReason: "end_turn" as const };
    });
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = () => undefined;
  const gh = async () => ({ installed: true, signedIn: true, account: "lau" });
  const leads = new Leads(
    ctx,
    hub,
    DEFAULT_CONFIG,
    () => ({ target: agent }),
    () => undefined,
    () => [],
    gh,
  );
  const [first, second] = await Promise.allSettled([leads.start("p"), leads.start("p")]);
  assert.match(second.status === "rejected" ? String(second.reason) : "", /The lead for p is still starting/);
  const lead = leads.get(first.status === "fulfilled" ? first.value : "");
  await lead.prompt("One");
  writeFileSync(join(ctx, "factory/projects/p/notes/a.md"), "Freeze on Friday");
  await lead.prompt("Two");
  await lead.prompt("Three");
  assert.doesNotMatch(prompts[0], /Project context changed/);
  assert.match(prompts[1], /^Project context changed\. The new context:\n\nBrief\n\n## Notes[\s\S]*Freeze on Friday[\s\S]*Two$/);
  assert.equal(prompts[2], "Three");
  await leads.closeAll();
});

test("the Context box view has each item with its text, the total, the caps, the review date and problems", () => {
  const ctx = repo();
  writeFileSync(
    join(ctx, "factory/projects/p/project.yaml"),
    "version: 1\nname: p\ndescription: P\nrepos: [{ github: a/b }]\nreview_by: 2027-03-11\nthreads: { approval: ask, workspace: local }\ncontext_files: [gone.md]\n",
  );
  const view = contextView(ctx, "p");
  assert.deepEqual([view.project, view.total, view.cap, view.fileCap, view.review_by], ["p", 9, 24 * 1024, 8 * 1024, "2027-03-11"]);
  assert.deepEqual(
    view.items.map((i) => [i.kind, i.text]),
    [
      ["brief", "Brief"],
      ["note", "Note"],
    ],
  );
  assert.deepEqual(view.problems, ["gone.md does not exist"]);
  assert.equal(view.hash, contextBlock(readProject(ctx, "p")).hash);
});
