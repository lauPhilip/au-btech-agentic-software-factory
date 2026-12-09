// WebSocket hub for the Desk: one socket per open UI tab, JSON events out to every tab, and named handlers for messages coming back from the UI.
import { WebSocketServer, type WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

export interface DeskEvent {
  type: string;
  session?: string;
  data?: unknown;
}

export type Handler = (event: DeskEvent, reply: (e: DeskEvent) => void) => void;

export class Hub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly handlers = new Map<string, Handler>();
  private readonly greeting: () => DeskEvent;

  constructor(greeting: () => DeskEvent) {
    this.greeting = greeting;
  }

  on(type: string, handler: Handler): void {
    this.handlers.set(type, handler);
  }

  broadcast(event: DeskEvent): void {
    const text = JSON.stringify(event);
    for (const client of this.wss.clients) client.send(text);
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    this.wss.handleUpgrade(req, socket, head, (ws) => this.attach(ws));
  }

  close(): void {
    for (const client of this.wss.clients) client.terminate();
    this.wss.close();
  }

  private attach(ws: WebSocket): void {
    const reply = (e: DeskEvent) => ws.send(JSON.stringify(e));
    reply(this.greeting());
    ws.on("message", (raw) => {
      const event = parse(raw.toString());
      if (!event) return reply({ type: "error", data: "messages must be JSON with a type" });
      const handler = this.handlers.get(event.type);
      if (!handler) return reply({ type: "error", data: `unknown message type ${event.type}` });
      handler(event, reply);
    });
  }
}

function parse(text: string): DeskEvent | undefined {
  try {
    const value = JSON.parse(text);
    return typeof value?.type === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}
