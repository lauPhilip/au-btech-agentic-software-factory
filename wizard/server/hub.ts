// Event hub for the Wizard: any number of attached UI clients (each Electron window over IPC), JSON events out to every client, and named handlers for messages coming back from a client.
export interface DeskEvent {
  type: string;
  session?: string;
  data?: unknown;
}

export type Handler = (event: DeskEvent, reply: (e: DeskEvent) => void) => void;
export type Send = (e: DeskEvent) => void;

export interface Client {
  receive(raw: unknown): void;
  detach(): void;
}

export class Hub {
  private readonly handlers = new Map<string, Handler>();
  private readonly clients = new Set<Send>();
  private readonly greeting: () => DeskEvent;

  constructor(greeting: () => DeskEvent) {
    this.greeting = greeting;
  }

  on(type: string, handler: Handler): void {
    this.handlers.set(type, handler);
  }

  broadcast(event: DeskEvent): void {
    for (const send of this.clients) send(event);
  }

  attach(send: Send): Client {
    this.clients.add(send);
    send(this.greeting());
    return {
      receive: (raw) => {
        const event = parse(raw);
        if (!event) return send({ type: "error", data: "messages must be JSON with a type" });
        const handler = this.handlers.get(event.type);
        if (!handler) return send({ type: "error", data: `unknown message type ${event.type}` });
        handler(event, send);
      },
      detach: () => void this.clients.delete(send),
    };
  }

  close(): void {
    this.clients.clear();
  }

}

function parse(raw: unknown): DeskEvent | undefined {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    return typeof value?.type === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}
