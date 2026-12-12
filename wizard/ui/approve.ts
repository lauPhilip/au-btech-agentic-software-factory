// Plain words for approval cards: what the agent wants to do, and why it needs a person's OK, from the zone gate's verdict.
// The gate's own reason stays available as the rule detail.
export interface Verdict {
  rule?: string;
  reason?: string;
  zone?: string;
  level?: number;
}

export const LEVELS = ["autocomplete", "intern", "junior", "developer", "team", "dark factory"];

export function allowed(level: number): string {
  return level >= 3 ? "read, edit, run commands" : level === 2 ? "read, edit" : level === 1 ? "read" : "nothing on their own";
}

const ACTIONS: Record<string, string> = {
  read: "read files",
  search: "search the code",
  think: "think",
  edit: "change files",
  delete: "delete files",
  move: "move files",
  execute: "run a command",
  fetch: "fetch something from the internet",
};

const REASONS: [RegExp, string][] = [
  [/outside the worktree/, "It touches files outside this thread's own folder."],
  [/no file location/, "The agent did not say which files it touches, so no rule can allow it."],
  [/irreversible/, "This connector action cannot be undone."],
  [/^(.+) is a sensitive command$/, "$1 is on the sensitive commands list, so it always needs a person."],
  [/fetching from the network/, "Fetching from the internet always needs a person."],
  [/always asks/, "This kind of tool always needs a person."],
  [/local-only zones/, "This repo has zones only for local models, and the agent did not say which files it touches."],
  [/local model/, "This zone is only for agents on a local model."],
];

export function action(kind: string | undefined): string {
  return ACTIONS[kind ?? ""] ?? "use a tool";
}

export function why(verdict: Verdict, kind: string | undefined): string {
  const reason = verdict.reason ?? "";
  const known = REASONS.find(([pattern]) => pattern.test(reason));
  if (known) return known[0].source.startsWith("^") ? reason.replace(known[0], known[1]) : known[1];
  if (verdict.zone !== undefined && verdict.level !== undefined) {
    const name = LEVELS[verdict.level] ?? `level ${verdict.level}`;
    return `The ${verdict.zone} zone is at level ${verdict.level} (${name}). Agents there may not ${action(kind)} on their own.`;
  }
  if (verdict.rule === "lead") return "The lead needs your OK for this.";
  return reason;
}
