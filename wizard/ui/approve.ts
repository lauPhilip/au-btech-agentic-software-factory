// Plain words for approval cards: what the agent wants to do, and why it needs a person's OK, from the zone gate's verdict. Zone modes are manual, auto or closed (ADR-0005).
// The gate's own reason stays available as the rule detail.
export interface Verdict {
  rule?: string;
  reason?: string;
  zone?: string;
  mode?: string;
}

export type ZoneMode = "manual" | "auto" | "closed";

export function modeOf(zone: { mode?: string; closed?: boolean }): ZoneMode {
  if (zone.closed) return "closed";
  return zone.mode === "auto" ? "auto" : "manual";
}

export function allowed(mode: ZoneMode): string {
  return mode === "auto"
    ? "read, edit and run commands; ask on sensitive things"
    : mode === "manual"
      ? "read; ask before each edit or command"
      : "nothing; they never see these files";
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
  [/connector write tool/, "This connector action changes data in a connected system. Allow it only for a test account; you can change it back."],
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
  if (verdict.zone !== undefined && verdict.mode !== undefined) {
    return `The ${verdict.zone} zone is ${modeOf(verdict)}. Agents there ask before they ${action(kind)}.`;
  }
  if (verdict.rule === "lead") return "The lead needs your OK for this.";
  return reason;
}
