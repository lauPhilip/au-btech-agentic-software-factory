// How big the first model request is for the lead and a thread, full and slim (specs/local-slim/proposal.md). Starts a fake model server on
// this machine, runs the local profile's pinned agent from factory/wizard.yaml against it with the Wizard's own session options, and saves
// the main request for the user's message (the biggest one; a short title request goes alongside it). Prints system prompt, tools and message sizes; tokens are characters / 4.
// Run it after an agent upgrade: a prompt that grows past the slim numbers in docs/agents.md hurts small local models first.
// Usage: npm run prompt-size -- [repo] (default: this repo, its first project). Needs npx to fetch the agent once.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { readConfig } from "../../wizard/server/config.ts";
import { primer } from "../../wizard/server/lead.ts";
import { readProjects } from "../../wizard/server/projects.ts";
import { sessionMeta, spawnAgent } from "../../wizard/server/runner.ts";
import type { Slim } from "../../wizard/server/slim.ts";

type Body = { system?: { text: string }[] | string; tools?: { name: string }[]; messages?: unknown[] };

const repo = resolve(process.argv[2] ?? ".");
const seen: Body[] = [];

function answer(req: IncomingMessage, res: ServerResponse, body: string): void {
  if (req.method !== "POST" || !req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) {
    res.writeHead(req.url?.includes("count_tokens") ? 200 : 404, { "content-type": "application/json" }).end('{"input_tokens":1}');
    return;
  }
  seen.push(JSON.parse(body) as Body);
  const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const usage = { input_tokens: 1, output_tokens: 1 };
  send("message_start", { message: { id: "m", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, usage } });
  send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  send("content_block_delta", { index: 0, delta: { type: "text_delta", text: "ok" } });
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } });
  send("message_stop", {});
  res.end();
}

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk.toString()));
  req.on("end", () => answer(req, res, body));
});
await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
const port = (server.address() as { port: number }).port;

const config = readConfig(repo);
const local = config.agents.profiles.local ?? config.agents.profiles[config.agents.default];
const project = readProjects(repo)[0];
const lead = project ? primer(project) : "You are the lead agent.";
const wizardTools = [{ name: "wizard", command: process.execPath, args: ["--import", "tsx", resolve("wizard/mcp.ts")], env: [] }];

async function measure(kind: Slim, slim: boolean): Promise<Body | undefined> {
  const home = mkdtempSync(join(tmpdir(), "prompt-size-"));
  const env = { ...local.env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_AUTH_TOKEN: "fake", ANTHROPIC_API_KEY: "", CLAUDE_CONFIG_DIR: home };
  const { target, child } = spawnAgent({ command: local.command, args: local.args, env }, repo);
  const before = seen.length;
  const meta = sessionMeta(repo, kind === "lead" ? lead : "", slim ? kind : undefined);
  const servers = kind === "lead" ? wizardTools : [];
  const text = kind === "lead" ? "Add a health page to the app." : "Add a health page to the app, then run the tests.";
  try {
    await acp
      .client({ name: "prompt-size" })
      .onRequest(acp.methods.client.session.requestPermission, () => ({ outcome: { outcome: "cancelled" as const } }))
      .connectWith(target, async (context) => {
        await context.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: { name: "prompt-size", version: "0" },
        });
        const session = await context.request(acp.methods.agent.session.new, { cwd: repo, mcpServers: servers, _meta: meta });
        await context.request(acp.methods.agent.session.prompt, { sessionId: session.sessionId, prompt: [{ type: "text", text }] });
      });
  } finally {
    const gone = new Promise((done) => child.once("exit", done));
    child.kill();
    await gone;
    rmSync(home, { recursive: true, force: true, maxRetries: 10 });
  }
  const asked = seen.slice(before).filter((b) => JSON.stringify(b.messages ?? []).includes(text));
  return asked.sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)[0];
}

const size = (value: unknown) => (typeof value === "string" ? value.length : JSON.stringify(value ?? "").length);
const rows = ["| Session | System prompt | Tools | Messages | Total |", "| --- | --- | --- | --- | --- |"];
for (const [kind, slim] of [
  ["lead", false],
  ["lead", true],
  ["thread", false],
  ["thread", true],
] as [Slim, boolean][]) {
  const body = await measure(kind, slim);
  const name = `${kind === "lead" ? "Lead" : "Thread"}, ${slim ? "slim" : "full"}`;
  if (!body) {
    rows.push(`| ${name} | no request seen | | | |`);
    continue;
  }
  const system = Array.isArray(body.system) ? body.system.map((b) => b.text).join("") : (body.system ?? "");
  const [s, t, m] = [size(system), size(body.tools), size(body.messages)];
  const names = (body.tools ?? []).map((tool) => tool.name).filter((n) => n !== "DeferredToolPlaceholder");
  rows.push(`| ${name} | ${s} chars | ${names.length} (${t} chars): ${names.join(", ")} | ${m} chars | ~${Math.round((s + t + m) / 4)} tokens |`);
}
server.close();
console.log(`Agent: ${[local.command, ...local.args].join(" ")}\n\n${rows.join("\n")}`);
