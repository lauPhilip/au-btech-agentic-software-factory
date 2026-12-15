// Scripted ACP agent for the demo GIF (test/demo/record.ts): plays one story, invoice dates in the Danish format, at a human pace. It never calls a model,
// so every recording is the same. The lead starts one thread, the thread plans, edits, asks to run npm test, commits, and the Verify station says verified.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const TASK = "Show invoice dates as 20.11.2026";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let servers = [];
let cwd = ".";
const leads = new Set();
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
