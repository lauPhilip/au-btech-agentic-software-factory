// What waits for a person: approval cards in threads, in the lead chat, and new-thread approvals. The header shows the count and jumps to
// the first one; when the count goes up while the window is in the background, a desktop notification says so.
import type { State } from "./types.ts";

export interface Waiting {
  count: number;
  thread?: string;
  text: string;
}

export function waiting(state: State): Waiting {
  const threads = Object.values(state.threads).filter((t) => t.pending > 0 && t.state !== "done" && t.state !== "stopped");
  const leads = Object.values(state.leads).reduce((n, l) => n + l.pending, 0);
  const cards = state.approvals.filter((a) => a.answer === undefined).length;
  const count = threads.reduce((n, t) => n + t.pending, 0) + leads + cards;
  const first = threads[0];
  const text = first ? `${first.title || first.branch} needs your OK` : leads + cards > 0 ? "The lead needs your OK" : "";
  return { count, thread: first?.id, text };
}

export function shouldNotify(before: number, after: number, focused: boolean): boolean {
  return after > before && !focused;
}

export function watch(read: () => State, subscribe: (listener: () => void) => void): void {
  let seen = waiting(read()).count;
  subscribe(() => {
    const now = waiting(read());
    if (shouldNotify(seen, now.count, document.hasFocus()) && typeof Notification !== "undefined") {
      const note = new Notification("Factory Wizard needs you", { body: now.text });
      note.onclick = () => window.focus();
    }
    seen = now.count;
  });
}
