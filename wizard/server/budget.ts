// Budget per thread for Factory Wizard: `budget:` in factory/wizard.yaml caps the agent minutes (default 60) and, if set, the tokens one thread may use.
// When a thread reaches a cap the Wizard stops the running turn, and at the end of that turn logs budget.hit, skips the checks and sends no more
// prompts (repair tries included) until a person decides.
// The person adds one more budget (budget.added) or stops the thread. A cap of 0 turns that limit off.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

export interface Budget {
  threadMinutes: number;
  threadTokens: number;
}

export interface Hit {
  limit: "minutes" | "tokens";
  used: number;
  cap: number;
  grants: number;
}

export const DEFAULT_BUDGET: Budget = { threadMinutes: 60, threadTokens: 0 };

const cap = (raw: unknown, fallback: number) => {
  const n = Number(raw ?? fallback);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function readBudget(repo: string): Budget {
  const path = join(repo, "factory/wizard.yaml");
  const raw = existsSync(path) ? (parse(readFileSync(path, "utf8"))?.budget ?? {}) : {};
  return { threadMinutes: cap(raw.thread_minutes, DEFAULT_BUDGET.threadMinutes), threadTokens: cap(raw.thread_tokens, DEFAULT_BUDGET.threadTokens) };
}

type Usage = { seconds?: number; tokens?: { total?: number } };
type Prompt = (text: string) => Promise<unknown>;

export class Guard {
  seconds = 0;
  tokens = 0;
  grants = 1;
  hit?: Hit;
  private expired = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly budget: Budget,
    private readonly send: Prompt,
    private readonly stopTurn: () => Promise<void>,
    private readonly emit: (type: string, data: unknown) => void,
  ) {}

  over(): Hit | undefined {
    const { threadMinutes, threadTokens } = this.budget;
    const minutes = this.seconds / 60;
    if (threadMinutes > 0 && minutes >= threadMinutes * this.grants) return { limit: "minutes", used: Math.round(minutes), cap: threadMinutes * this.grants, grants: this.grants };
    if (threadTokens > 0 && this.tokens >= threadTokens * this.grants) return { limit: "tokens", used: this.tokens, cap: threadTokens * this.grants, grants: this.grants };
    return undefined;
  }

  usage(data: unknown): void {
    const u = (data ?? {}) as Usage;
    this.seconds += Number(u.seconds ?? 0);
    this.tokens += Number(u.tokens?.total ?? 0);
  }

  settle(): Hit | undefined {
    if (this.hit) return this.hit;
    const cap = this.budget.threadMinutes * this.grants;
    const hit = this.over() ?? (this.expired ? { limit: "minutes" as const, used: cap, cap, grants: this.grants } : undefined);
    if (!hit) return undefined;
    this.hit = hit;
    this.emit("budget.hit", hit);
    return hit;
  }

  async prompt(text: string): Promise<unknown> {
    if (this.settle()) return undefined;
    const left = this.budget.threadMinutes > 0 ? this.budget.threadMinutes * this.grants * 60_000 - this.seconds * 1000 : 0;
    if (left > 0) this.timer = setTimeout(() => void this.timeUp(), left);
    try {
      return await this.send(text);
    } finally {
      clearTimeout(this.timer);
    }
  }

  add(): void {
    this.grants += 1;
    this.hit = undefined;
    this.expired = false;
    this.emit("budget.added", { grants: this.grants, minutes: this.budget.threadMinutes * this.grants, tokens: this.budget.threadTokens * this.grants });
  }

  private async timeUp(): Promise<void> {
    this.expired = true;
    await this.stopTurn().catch(() => undefined);
  }
}
