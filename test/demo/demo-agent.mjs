// Scripted ACP agent for the demo GIF (test/demo/record.ts): plays one story, invoice dates in the Danish format, at a human pace. It never calls a model,
// so every recording is the same. The lead starts one thread, the thread plans, edits, asks to run npm test, commits, and the Verify station says verified.
// With DEMO_STORY set to a JSON story (test/demo/eshop.json), it plays that instead: each turn names a role (lead, report, thread, verify) and an
// optional match on the prompt, and its steps say, think, read, edit (asks first, then writes or replaces text), run (asks first, then really runs
// the command), commit, or start a thread. A refused ask ends the turn. Used by test/demo/eshop.ts for the simulated run on eShopOnWeb.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const TASK = "Show invoice dates as 20.11.2026";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let servers = [];
let cwd = ".";
const leads = new Set();
const STORY = process.env.DEMO_STORY ? JSON.parse(readFileSync(process.env.DEMO_STORY, "utf8")) : undefined;
const played = new Set();

async function callWizard(name, args) {
  const wizard = servers.find((s) => s.name === "wizard");
  const env = { ...process.env, ...Object.fromEntries(wizard.env.map((e) => [e.name, e.value])) };
  const tools = new Client({ name: "demo-agent", version: "1.0.0" });
  await tools.connect(new StdioClientTransport({ command: wizard.command, args: wizard.args, env }));
  try {
    return (await tools.callTool({ name, arguments: args }, undefined, { timeout: 300_000 })).content[0].text;
  } finally {
    await tools.close();
  }
}

function roleOf(text, sessionId) {
  if (text.includes("You are the Verify station")) return "verify";
  if (leads.has(sessionId)) return "report";
  if (text.includes("You are the lead agent")) return (leads.add(sessionId), "lead");
  return "thread";
}

async function ask(client, sessionId, id, title, kind, path) {
  const answer = await client.request(acp.methods.client.session.requestPermission, {
    sessionId,
    toolCall: { toolCallId: id, title, kind, status: "pending", locations: [{ path }] },
    options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }],
  });
  return answer.outcome.optionId === "once";
}

function writeFile(path, step) {
  const file = join(cwd, path);
  mkdirSync(dirname(file), { recursive: true });
  if (step.find === undefined) return writeFileSync(file, step.text);
  const old = readFileSync(file, "utf8");
  const eol = old.includes("\r\n") ? "\r\n" : "\n";
  const find = step.find.replaceAll("\n", eol);
  if (!old.includes(find)) throw new Error(`${path} does not contain the text to replace`);
  writeFileSync(file, old.replace(find, step.text.replaceAll("\n", eol)));
}

async function play(text, sessionId, client, update, say) {
  const role = roleOf(text, sessionId);
  const i = STORY.turns.findIndex((t, n) => !played.has(n) && t.role === role && (!t.match || new RegExp(t.match).test(text)));
  if (i < 0) return say("Nothing more to do here.");
  if (STORY.turns[i].once !== false) played.add(i);
  let n = 0;
  for (const step of STORY.turns[i].steps) {
    const id = `s${i}-${n++}`;
    if (step.wait) await wait(step.wait);
    if (step.say) await say(step.say);
    if (step.think) await update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: step.think } });
    if (step.read) await update({ sessionUpdate: "tool_call", toolCallId: id, title: `Read ${step.read}`, kind: "read", status: "completed", locations: [{ path: step.read }] });
    if (step.edit) {
      if (!(await ask(client, sessionId, id, `Edit ${step.edit}`, "edit", step.edit))) return say("You said no, so I stopped.");
      writeFile(step.edit, step);
      await update({ sessionUpdate: "tool_call", toolCallId: id, title: `Edit ${step.edit}`, kind: "edit", status: "completed", locations: [{ path: step.edit }] });
    }
    if (step.run) {
      if (!(await ask(client, sessionId, id, `Run ${step.run}`, "execute", step.path ?? "."))) return say("You said no, so I stopped.");
      await update({ sessionUpdate: "tool_call", toolCallId: id, title: step.run, kind: "execute", status: "in_progress" });
      const r = spawnSync(step.run, { cwd, shell: true, encoding: "utf8", timeout: 15 * 60_000 });
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-15).join("\n");
      await update({ sessionUpdate: "tool_call_update", toolCallId: id, status: r.status === 0 ? "completed" : "failed", content: [{ type: "content", content: { type: "text", text: `${out}\nexit code ${r.status}` } }] });
      const errors = out.split("\n").filter((l) => /error|fail/i.test(l)).slice(-5).join("\n") || out.split("\n").slice(-5).join("\n");
      await say(r.status === 0 ? `${step.run} passed.\n\n` : `${step.run} failed with exit code ${r.status}:\n${errors}\n\n`);
    }
    if (step.commit) {
      execFileSync("git", ["-C", cwd, "add", "--", ...step.files]);
      execFileSync("git", ["-C", cwd, "-c", "user.name=demo-agent", "-c", "user.email=agent@example.com", "commit", "-qm", step.commit]);
    }
    if (step.start) {
      const r = await callWizard("start_thread", step.start);
      await say(r.startsWith("not") ? `Thread not started: ${r}` : "Thread started.");
    }
  }
}
const app = acp
  .agent({ name: "demo-agent" })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { auth: { status: {} } },
    authMethods: [{ id: "demo-login", name: "Log in", type: "terminal", args: ["--login"] }],
  }))
  .onRequest(acp.methods.agent.auth.status, () => ({ state: "authenticated", accounts: [{ label: "Demo", email: "demo@example.com" }] }))
  .onRequest(acp.methods.agent.session.new, ({ params }) => {
    servers = params.mcpServers;
    cwd = params.cwd;
    return { sessionId: `demo-${Date.now()}` };
  })
  .onNotification(acp.methods.agent.session.cancel, () => undefined)
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const text = params.prompt.map((p) => (p.type === "text" ? p.text : "")).join("");
    const update = (u) => client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u });
    const say = async (s) => {
      for (const word of s.split(/(?<= )/)) {
        await update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: word } });
        await wait(35);
      }
    };
    if (STORY) {
      await play(text, params.sessionId, client, update, say);
      return { stopReason: "end_turn" };
    }
    if (text.includes("You are the Verify station")) {
      await wait(1200);
      await say("Checked the change against the invoice rules.\n\nFinding: minor docs README.md:1 Mention the new date format. Fix: add one line\nVerdict: verified");
      return { stopReason: "end_turn" };
    }
    if (leads.has(params.sessionId)) {
      await wait(300);
      await say("Good. Check its diff, run the checks and press Verify before you open the PR.");
      return { stopReason: "end_turn" };
    }
    if (text.includes("You are the lead agent")) {
      leads.add(params.sessionId);
      await wait(500);
      await say("Small change in one place. I'll start one thread for it, with a test.\n\n");
      const wizard = servers.find((s) => s.name === "wizard");
      const env = { ...process.env, ...Object.fromEntries(wizard.env.map((e) => [e.name, e.value])) };
      const tools = new Client({ name: "demo-agent", version: "1.0.0" });
      await tools.connect(new StdioClientTransport({ command: wizard.command, args: wizard.args, env }));
      try {
        const r = await tools.callTool({ name: "start_thread", arguments: { title: TASK, task: `${TASK} (Danish format dd.mm.yyyy). Add a test.` } }, undefined, { timeout: 300_000 });
        await say(r.content[0].text.startsWith("not") ? "Thread not started." : "Thread started.");
      } finally {
        await tools.close();
      }
      return { stopReason: "end_turn" };
    }
    const plan = (s) => update({ sessionUpdate: "plan", entries: [
      { content: "Find where invoice dates are formatted", priority: "medium", status: s[0] },
      { content: "Use dd.mm.yyyy", priority: "medium", status: s[1] },
      { content: "Add a test and run it", priority: "medium", status: s[2] },
    ] });
    await plan(["in_progress", "pending", "pending"]);
    await update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "The date helper is probably shared by the PDF and the web view." } });
    await wait(700);
    await update({ sessionUpdate: "tool_call", toolCallId: "r1", title: "Read src/invoice/format.ts", kind: "read", status: "completed", locations: [{ path: "src/invoice/format.ts" }] });
    await wait(600);
    await plan(["completed", "in_progress", "pending"]);
    mkdirSync(join(cwd, "src/invoice"), { recursive: true });
    writeFileSync(join(cwd, "src/invoice/format.ts"), "export const invoiceDate = (d: Date) => d.toLocaleDateString(\"da-DK\", { day: \"2-digit\", month: \"2-digit\", year: \"numeric\" });\n");
    writeFileSync(join(cwd, "src/invoice/format.test.ts"), "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { invoiceDate } from \"./format.ts\";\n\ntest(\"invoice dates use the Danish format\", () => {\n  assert.equal(invoiceDate(new Date(2026, 10, 20)), \"20.11.2026\");\n});\n");
    await update({ sessionUpdate: "tool_call", toolCallId: "e1", title: "Edit src/invoice/format.ts", kind: "edit", status: "completed", locations: [{ path: "src/invoice/format.ts" }] });
    await wait(600);
    await plan(["completed", "completed", "in_progress"]);
    await client.request(acp.methods.client.session.requestPermission, {
      sessionId: params.sessionId,
      toolCall: { toolCallId: "run", title: "Run npm test", kind: "execute", status: "pending", locations: [{ path: "src/invoice/format.ts" }] },
      options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }],
    });
    await update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "npm test", kind: "execute", status: "completed", content: [{ type: "content", content: { type: "text", text: "# pass 14\n# fail 0" } }] });
    const git = (...a) => execFileSync("git", ["-C", cwd, ...a]);
    git("add", "-A");
    git("-c", "user.name=agent", "-c", "user.email=agent@example.com", "commit", "-qm", "(fix): show invoice dates as dd.mm.yyyy");
    await plan(["completed", "completed", "completed"]);
    await wait(400);
    await say(`Done. Invoice dates now show as 20.11.2026, and a test covers it.`);
    return { stopReason: "end_turn" };
  });

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
