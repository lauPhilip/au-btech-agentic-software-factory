// Stop switch for Factory Wizard. Stop all stops every running turn, closes queued threads, and blocks new threads until Resume; it logs factory.stopped
// and factory.resumed. A factory/STOP file in the repo is the company's emergency brake: every Wizard checks it before a thread starts and every
// 15 seconds, and stops all when it appears. Only deleting the file lifts it. Its first line is shown as the reason.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";

export const STOP_FILE = "factory/STOP";
const POLL = 15_000;

export function stopFileReason(repo: string): string | undefined {
  const path = join(repo, STOP_FILE);
  if (!existsSync(path)) return undefined;
  const first = readFileSync(path, "utf8").split("\n")[0].trim();
  return `${STOP_FILE} is in the repo${first ? `: ${first}` : ""}. Delete it to go on.`;
}

export class Brake {
  private held = false;
  private fileSeen = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly repo: string,
    private readonly hub: Hub,
    private readonly stopAll: () => Promise<void>,
    private readonly log: Log,
  ) {}

  stopped(): string | undefined {
    return stopFileReason(this.repo) ?? (this.held ? "a person pressed Stop all. Press Resume to go on." : undefined);
  }

  register(poll = POLL): void {
    this.hub.on("factory.stop", () => void this.stop("human"));
    this.hub.on("factory.resume", () => this.resume());
    this.hub.on("factory.brake.get", (_e, reply) => reply(this.status()));
    this.timer = setInterval(() => void this.watch(), poll);
    this.timer.unref?.();
    void this.watch();
  }

  dispose(): void {
    clearInterval(this.timer);
  }

  async stop(by: "human" | "config"): Promise<void> {
    if (by === "human") this.held = true;
    const reason = this.stopped() ?? "";
    this.log("wizard", "factory.stopped", { reason, file: by === "config" }, { actor: by });
    this.hub.broadcast(this.status());
    await this.stopAll();
  }

  resume(): void {
    this.held = false;
    const reason = stopFileReason(this.repo);
    if (reason) {
      this.hub.broadcast({ type: "error", data: `Not resumed: ${reason}` });
      return;
    }
    this.log("wizard", "factory.resumed", {}, { actor: "human" });
    this.hub.broadcast(this.status());
  }

  private status() {
    const reason = this.stopped();
    return { type: reason ? "factory.stopped" : "factory.resumed", data: { reason: reason ?? "" } };
  }

  private async watch(): Promise<void> {
    const there = stopFileReason(this.repo) !== undefined;
    if (there && !this.fileSeen) {
      this.fileSeen = true;
      await this.stop("config");
    } else if (!there && this.fileSeen) {
      this.fileSeen = false;
      if (!this.held) this.resume();
    }
  }
}

interface Threads {
  list(): { id: string; state: string }[];
  cancel(id: string): Promise<void>;
  close(id: string): Promise<void>;
}

export async function stopThreads(threads: Threads, approvals: { declineAll(): void }): Promise<void> {
  approvals.declineAll();
  const stop = (t: { id: string; state: string }) => (t.state === "queued" ? threads.close(t.id) : ["working", "waiting"].includes(t.state) ? threads.cancel(t.id) : Promise.resolve());
  await Promise.all(threads.list().map((t) => stop(t).catch(() => undefined)));
}
