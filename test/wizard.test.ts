// Tests for the Factory Wizard lead agent: it starts with the project context, gets the Wizard MCP servers, may use thread tools and read,
// and is refused when it tries to edit code or run commands. Uses an in-process ACP agent. test/checks.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as acp from "@agentclientprotocol/sdk";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { judgeLead } from "../wizard/server/gate.ts";
import { Leads, primer } from "../wizard/server/lead.ts";
import { readProject } from "../wizard/server/projects.ts";
import { DEFAULT_CONFIG } from "../wizard/server/sessions.ts";

const OPTIONS = [
  { optionId: "yes", name: "Allow", kind: "allow_once" as const },
  { optionId: "no", name: "Reject", kind: "reject_once" as const },
];

function leadAgent(seen: { prompts: string[]; mcp: unknown[]; answers: string[] }) {
  return acp
    .agent({ name: "fake-lead" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, ({ params }) => {
      seen.mcp.push(...params.mcpServers);
      return { sessionId: "lead" };
    })
    .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
      seen.prompts.push(params.prompt.map((p) => (p.type === "text" ? p.text : "")).join(""));
      const calls = [
        { toolCallId: "e", title: "Edit src/cli.ts", kind: "edit" as const },
        { toolCallId: "t", title: "mcp__wizard__start_thread", kind: "other" as const },
        { toolCallId: "r", title: "Read README.md", kind: "read" as const },
      ];
      for (const toolCall of calls) {
        const answer = await client.request(acp.methods.client.session.requestPermission, { sessionId: params.sessionId, toolCall, options: OPTIONS });
        seen.answers.push(answer.outcome.outcome === "selected" ? answer.outcome.optionId : "cancelled");
      }
      return { stopReason: "end_turn" as const };
    });
}

test("the lead starts with the project context and may coordinate but not code", async () => {
  const seen = { prompts: [] as string[], mcp: [] as unknown[], answers: [] as string[] };
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  const server = { name: "wizard", command: "node", args: ["mcp.js"], env: [] };
  const leads = new Leads(".", hub, DEFAULT_CONFIG, () => ({ target: leadAgent(seen) }), () => undefined, () => [server]);

  const id = await leads.start("factory");
  assert.deepEqual(seen.mcp, [server]);
  await leads.get(id).prompt("Plan the Windows installer");
  await leads.get(id).prompt("Go ahead");
  assert.match(seen.prompts[0], /lead agent for the Factory Wizard project "factory"/);
  assert.match(seen.prompts[0], /The lead agent coordinates/);
  assert.match(seen.prompts[0], /Plan the Windows installer$/);
  assert.equal(seen.prompts[1], "Go ahead");
  assert.deepEqual(seen.answers.slice(0, 3), ["no", "yes", "yes"]);
  assert.ok(events.every((e) => e.type.startsWith("lead.") && e.session === id));
  assert.ok(events.some((e) => e.type === "lead.permission.auto"));
  await leads.closeAll();
  assert.throws(() => leads.get(id));
});

test("the lead's gate allows reads and thread tools, refuses code changes and asks for the rest", () => {
  const call = (kind: acp.ToolKind, title = "tool") => ({ toolCallId: "c", kind, title });
  assert.equal(judgeLead(call("search")).verdict, "allow");
  assert.equal(judgeLead(call("other", "mcp__wizard__list_threads")).verdict, "allow");
  assert.equal(judgeLead(call("execute")).verdict, "deny");
  assert.equal(judgeLead(call("move")).verdict, "deny");
  assert.equal(judgeLead(call("fetch")).verdict, "ask");
  assert.match(primer({ ...readProject(".", "factory"), threads: { approval: "auto", workspace: "local" } }), /you may start them yourself/);
});
