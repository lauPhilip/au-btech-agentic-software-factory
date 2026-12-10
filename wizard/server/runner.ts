// ACP agent runner for the Wizard: connects to one agent per session, opens an ACP session in the session's worktree, streams updates out and sends permission requests to a decider.
import { spawn, type ChildProcess } from "node:child_process";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

export type Decide = (request: acp.RequestPermissionRequest) => Promise<acp.RequestPermissionOutcome>;
export type Emit = (type: string, data: unknown) => void;
export type Target = acp.Stream | acp.AgentApp;

export interface AgentCommand {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export function spawnAgent(agent: AgentCommand, cwd: string): { target: acp.Stream; child: ChildProcess } {
  const [command, args] = process.platform === "win32"
    ? [process.env.ComSpec ?? "cmd.exe", ["/d", "/c", agent.command, ...agent.args]]
    : [agent.command, agent.args];
  const child = spawn(command, args, { cwd, env: { ...process.env, ...agent.env }, stdio: ["pipe", "pipe", "inherit"] });
  child.stdin!.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code !== "EPIPE") throw err;
  });
  const output = Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>;
  const input = Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>;
  return { target: acp.ndJsonStream(output, input), child };
}

export class AgentRunner {
  private context?: acp.ClientContext;
  private sessionId = "";
  private release?: () => void;
  private done?: Promise<void>;

  constructor(
    private readonly cwd: string,
    private readonly emit: Emit,
    private readonly decide: Decide,
  ) {}

  async start(target: Target, mcpServers: acp.McpServer[] = []): Promise<string> {
    const app = acp
      .client({ name: "factory-wizard" })
      .onNotification(acp.methods.client.session.update, ({ params }) => this.emit("agent.update", params.update))
      .onRequest(acp.methods.client.session.requestPermission, async ({ params }) => ({ outcome: await this.decide(params) }));
    await new Promise<void>((ready, fail) => {
      this.done = app
        .connectWith(target, async (context) => {
          await context.request(acp.methods.agent.initialize, {
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: {},
            clientInfo: { name: "factory-wizard", version: "0.1.0" },
          });
          const session = await context.request(acp.methods.agent.session.new, { cwd: this.cwd, mcpServers });
          this.context = context;
          this.sessionId = session.sessionId;
          ready();
          await new Promise<void>((stop) => (this.release = stop));
        })
        .catch(fail);
    });
    return this.sessionId;
  }

  async prompt(text: string): Promise<acp.StopReason> {
    const response = await this.connected().request(acp.methods.agent.session.prompt, {
      sessionId: this.sessionId,
      prompt: [{ type: "text", text }],
    });
    this.emit("agent.stop", response.stopReason);
    return response.stopReason;
  }

  cancel(): Promise<void> {
    return this.connected().notify(acp.methods.agent.session.cancel, { sessionId: this.sessionId });
  }

  async close(): Promise<void> {
    this.release?.();
    await this.done;
  }

  private connected(): acp.ClientContext {
    if (!this.context) throw new Error("agent session has not started");
    return this.context;
  }
}
