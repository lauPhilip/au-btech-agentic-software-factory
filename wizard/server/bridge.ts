// Tool bridge between the Wizard main process and the thread tools MCP server that the lead agent runs: newline-delimited JSON over a
// local socket (a named pipe on Windows), with a per-run token. Nothing listens on a network port.
import { randomBytes } from "node:crypto";
import { createConnection, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type CallTool = (name: string, args: Record<string, unknown>) => Promise<string>;

export function socketPath(id = randomBytes(6).toString("hex")): string {
  return process.platform === "win32" ? `\\\\.\\pipe\\factory-wizard-${id}` : join(tmpdir(), `factory-wizard-${id}.sock`);
}

export async function serveTools(path: string, token: string, call: CallTool): Promise<Server> {
  const server = createServer((socket) => {
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      let line: number;
      while ((line = buffer.indexOf("\n")) >= 0) {
        const raw = buffer.slice(0, line);
        buffer = buffer.slice(line + 1);
        void answer(raw).then((reply) => socket.write(`${JSON.stringify(reply)}\n`));
      }
    });
    socket.on("error", () => undefined);
  });
  const answer = async (raw: string) => {
    let request: { id?: number; token?: string; name?: string; args?: Record<string, unknown> } = {};
    try {
      request = JSON.parse(raw);
      if (request.token !== token) throw new Error("bad token");
      return { id: request.id, ok: true, text: await call(String(request.name), request.args ?? {}) };
    } catch (err) {
      return { id: request.id, ok: false, text: (err as Error).message };
    }
  };
  await new Promise<void>((done) => server.listen(path, done));
  return server;
}

export function toolClient(path: string, token: string): CallTool {
  let next = 0;
  return (name, args) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      const socket = createConnection(path, () => socket.write(`${JSON.stringify({ id, token, name, args })}\n`));
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        if (!buffer.includes("\n")) return;
        socket.end();
        const reply = JSON.parse(buffer.slice(0, buffer.indexOf("\n"))) as { ok: boolean; text: string };
        if (reply.ok) resolve(reply.text);
        else reject(new Error(reply.text));
      });
      socket.on("error", reject);
    });
}
