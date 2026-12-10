// Thread approvals for the Wizard: when a project's threads.approval is ask, a new thread waits until the user approves or declines it on
// a card in the lead chat. The card is a thread.approval event; the answer comes back as a thread.approve message.
import { randomUUID } from "node:crypto";
import type { DeskEvent, Hub } from "./hub.ts";
import type { Approve } from "./tools.ts";

export class Approvals {
  private readonly waiting = new Map<string, (ok: boolean) => void>();

  constructor(private readonly hub: Hub) {
    hub.on("thread.approve", (e: DeskEvent) => {
      const data = (e.data ?? {}) as { id?: string; ok?: boolean };
      this.answer(String(data.id ?? ""), data.ok === true);
    });
  }

  ask(lead: string): Approve {
    return (title, task) =>
      new Promise((resolve) => {
        const id = randomUUID();
        this.waiting.set(id, resolve);
        this.hub.broadcast({ type: "thread.approval", session: lead, data: { id, title, task } });
      });
  }

  answer(id: string, ok: boolean): void {
    const resolve = this.waiting.get(id);
    this.waiting.delete(id);
    resolve?.(ok);
    if (resolve) this.hub.broadcast({ type: "thread.approved", data: { id, ok } });
  }

  declineAll(): void {
    for (const id of [...this.waiting.keys()]) this.answer(id, false);
  }
}
