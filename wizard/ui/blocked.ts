// Why a thread is blocked, in one plain line for the thread list and the top of the thread, from the repair loop's gap, its last checks or error.
// Raw check output stays in Diff and checks, behind "Show details".
import type { ConversationView } from "./types.ts";

const MISSING = /MODULE_NOT_FOUND|Cannot find (module|package)|ERR_MODULE_NOT_FOUND|command not found|is not recognized/;

export function blockedReason(c: Pick<ConversationView, "state" | "checks" | "error" | "gap">): string | undefined {
  if (c.state !== "blocked") return undefined;
  const checks = c.checks;
  if (checks && !checks.ok && checks.results.every((r) => r.ok)) {
    return MISSING.test(checks.output ?? "") ? "Checks could not run: the repo needs npm ci once." : "Checks could not run. See Diff and checks.";
  }
  if (c.gap) return `Needs a person: ${c.gap}`;
  if (checks && !checks.ok) {
    const failed = checks.results.filter((r) => !r.ok).map((r) => r.name);
    return `Checks fail: ${failed.join(", ")}. See Diff and checks.`;
  }
  if (c.error) return c.error.split("\n")[0];
  return "Something went wrong. See the Agent tab.";
}
