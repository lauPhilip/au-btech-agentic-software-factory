// Fake ACP agent for the Wizard feature tests: speaks ACP over stdio like a real agent but follows a fixed script, so tests need no model, account or network.
// It offers one terminal sign-in and reports itself signed in (or not, with FAKE_SIGNED_IN=no). It answers each prompt with "Done: <last line>".
// A last line with "ask" first asks permission to edit README.md and says whether it was allowed. A last line "start thread: <title>" calls
// start_thread on the Wizard MCP server it was given, like a lead agent does, and says the result.
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const signedIn = process.env.FAKE_SIGNED_IN !== "no";
const OPTIONS = [
  { optionId: "allow", name: "Allow", kind: "allow_once" },
  { optionId: "reject", name: "Reject", kind: "reject_once" },
];
const servers = new Map();
let sessions = 0;

const say = (client, sessionId, text) =>
  client.notify(acp.methods.client.session.update, { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } });

async function startThread(sessionId, title) {
  const server = servers.get(sessionId)?.find((s) => s.name === "wizard");
  if (!server) return "no wizard MCP server";
  const env = Object.fromEntries(server.env.map((e) => [e.name, e.value]));
  const mcp = new Client({ name: "fake-agent", version: "1.0.0" });
  await mcp.connect(new StdioClientTransport({ command: server.command, args: server.args, env: { ...process.env, ...env } }));
  try {
    const result = await mcp.callTool({ name: "start_thread", arguments: { title, task: "ask to edit the readme" } });
    return result.content.map((c) => c.text ?? "").join("");
  } finally {
    await mcp.close();
  }
}

async function askToEdit(client, sessionId) {
  const toolCall = { toolCallId: "edit-readme", title: "Edit README.md", kind: "edit", locations: [{ path: "README.md" }] };
  const answer = await client.request(acp.methods.client.session.requestPermission, { sessionId, toolCall, options: OPTIONS });
  const allowed = answer.outcome.outcome === "selected" && answer.outcome.optionId === "allow";
  await say(client, sessionId, allowed ? "Edit allowed. " : "Edit refused. ");
}

const app = acp
  .agent({ name: "fake-agent" })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { auth: { status: {} } },
    authMethods: [{ id: "fake-login", name: "Log in with Fake", type: "terminal", args: ["--login"] }],
  }))
  .onRequest(acp.methods.agent.auth.status, () => (signedIn ? { state: "authenticated", accounts: [{ label: "Test", email: "test@example.com" }] } : { state: "unauthenticated" }))
  .onRequest(acp.methods.agent.session.new, ({ params }) => {
    const sessionId = `fake-${++sessions}`;
    servers.set(sessionId, params.mcpServers);
    return { sessionId };
  })
  .onNotification(acp.methods.agent.session.cancel, () => undefined)
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const text = params.prompt.map((p) => (p.type === "text" ? p.text : "")).join("");
    const last = text.trim().split("\n").at(-1) ?? "";
    if (/\bask\b/.test(last)) await askToEdit(client, params.sessionId);
    const thread = /^start thread: (.+)$/.exec(last);
    if (thread) await say(client, params.sessionId, `Thread tool said: ${await startThread(params.sessionId, thread[1])}. `);
    await say(client, params.sessionId, `Done: ${last}`);
    return { stopReason: "end_turn" };
  });

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
