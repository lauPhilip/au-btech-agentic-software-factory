// Thread states for the Wizard: one visible state per thread, derived from the thread's events, so the thread list and the lead agent
// can tell at a glance what each thread is doing. A done thread is closed to keep its context window small.
export const STATES = ["queued", "working", "waiting", "review", "blocked", "idle", "done", "stopped"] as const;
export type ThreadState = (typeof STATES)[number];

export const LABELS: Record<ThreadState, string> = {
  queued: "queued",
  working: "working",
  waiting: "waiting for you",
  review: "review ready",
  blocked: "blocked",
  idle: "idle",
  done: "done",
  stopped: "stopped",
};

export interface StateEvent {
  type: string;
  data?: unknown;
  pending?: number;
}

const FINAL: ThreadState[] = ["done", "stopped"];

export function nextState(state: ThreadState, event: StateEvent): ThreadState {
  if (FINAL.includes(state)) return state;
  const waiting = (event.pending ?? 0) > 0;
  switch (event.type) {
    case "session.started":
    case "session.prompt":
      return "working";
    case "permission.request":
      return "waiting";
    case "permission.answer":
      return waiting ? "waiting" : "working";
    case "agent.stop":
      return waiting ? "waiting" : "idle";
    case "checks":
      if ((event.data as { ok?: boolean } | undefined)?.ok === false) return state === "working" || state === "waiting" ? state : "blocked";
      return state === "blocked" ? "idle" : state;
    case "repair.try":
      return "working";
    case "repair.stop":
    case "budget.hit":
      return "blocked";
    case "budget.added":
      return state === "blocked" ? "idle" : state;
    case "pr.opened":
      return "review";
    case "error":
      return "blocked";
    case "thread.done":
      return "done";
    case "session.closed":
      return "stopped";
    default:
      return state;
  }
}
