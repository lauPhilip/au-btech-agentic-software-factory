// Motion in Factory Wizard: the Motion setting (System, On, Off) kept on this computer, and the flags on the root element that
// styles/_motion.scss reads. System follows the computer's reduce motion setting. Animations pause while the window is hidden.
// A closing page window waits CLOSE_MS for its zoom out, and not at all when motion is off. The header logo smokes more with more agents at work, up to 3.
// The budget meter has 12 cells: the larger share of the thread's minutes or tokens cap it has used, all 12 when the budget is hit.
import type { ConversationView, State } from "./types.ts";
import { BUDGET_GAP } from "./blocked.ts";

export type Motion = "system" | "on" | "off";

export const MOTIONS: { id: Motion; name: string }[] = [
  { id: "system", name: "System" },
  { id: "on", name: "On" },
  { id: "off", name: "Off" },
];

const KEY = "wizard.motion";

export function readMotion(saved: string | null | undefined): Motion {
  return MOTIONS.some((m) => m.id === saved) ? (saved as Motion) : "system";
}

export function loadMotion(): Motion {
  return readMotion(globalThis.localStorage?.getItem(KEY));
}

export function motionOn(setting: Motion = loadMotion(), reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false): boolean {
  return setting === "on" || (setting === "system" && !reduce);
}

export function smokeLevel(state: Pick<State, "leads" | "threads" | "stopped">): number {
  if (state.stopped) return 0;
  const working = [...Object.values(state.leads), ...Object.values(state.threads)].filter((c) => c.state === "working").length;
  return Math.min(3, working);
}

export const CELLS = 12;

export function budgetCells(c: Pick<ConversationView, "usage" | "budget" | "gap">): number {
  if (c.gap?.startsWith(BUDGET_GAP)) return CELLS;
  const { usage: u, budget: b } = c;
  if (!u || !b) return 0;
  const share = Math.max(b.minutes > 0 ? u.seconds / 60 / b.minutes : 0, b.tokens > 0 ? u.tokens / b.tokens : 0);
  return Math.min(CELLS, Math.floor(share * CELLS));
}

export const CLOSE_MS = 120;

export function closeDelay(on = motionOn()): number {
  return on ? CLOSE_MS : 0;
}

export function saveMotion(setting: Motion): void {
  globalThis.localStorage?.setItem(KEY, setting);
  document.documentElement.dataset.motion = setting;
}

export function startMotion(): void {
  const root = document.documentElement;
  root.dataset.motion = loadMotion();
  const hidden = () => root.toggleAttribute("data-hidden", document.hidden);
  document.addEventListener("visibilitychange", hidden);
  hidden();
}
