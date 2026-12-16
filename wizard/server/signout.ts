// Sign-out after idle time: when nobody has used the computer and no agent has run for sign_out_after_minutes, or the screen locks while no
// agent runs (sign_out_on_lock), the Wizard closes its idle agents, deletes its own agent logins and forgets typed API keys. Running work is
// never interrupted: the clock starts when the Wizard opens or the last agent stops. It warns two minutes before. 0 minutes turns it off.
import type { Hub } from "./hub.ts";

export interface Idle {
  seconds(): number;
  onLock(fn: () => void): void;
}

export interface SignOutSettings {
  minutes: number;
  onLock: boolean;
}

const WARN_SECONDS = 120;

export class IdleWatch {
  private warned = false;
  private out = false;
  private timer: NodeJS.Timeout | undefined;
  private lastBusy = 0;

  constructor(
    private readonly settings: SignOutSettings,
    private readonly idle: Idle,
    private readonly busy: () => boolean,
    private readonly signOut: (reason: "idle" | "lock") => Promise<void>,
    private readonly warn: (seconds: number) => void,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    this.lastBusy = this.now();
    const limit = this.settings.minutes * 60;
    if (limit > 0) {
      const tick = Math.max(250, Math.min(15_000, (limit * 1000) / 4));
      this.timer = setInterval(() => void this.check(), tick);
    }
    if (this.settings.onLock) this.idle.onLock(() => void (this.busy() || this.fire("lock")));
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async check(): Promise<void> {
    const limit = this.settings.minutes * 60;
    if (this.busy()) this.lastBusy = this.now();
    const idle = Math.min(this.idle.seconds(), (this.now() - this.lastBusy) / 1000);
    if (idle < Math.min(WARN_SECONDS, limit / 2)) {
      this.warned = false;
      this.out = false;
      return;
    }
    if (idle >= limit) return this.fire("idle");
    if (!this.warned && !this.out && limit - idle <= WARN_SECONDS) {
      this.warned = true;
      this.warn(Math.round(limit - idle));
    }
  }

  private async fire(reason: "idle" | "lock"): Promise<void> {
    if (this.out) return;
    this.out = true;
    await this.signOut(reason);
  }
}

export function registerSignOut(
  hub: Hub,
  settings: SignOutSettings,
  idle: Idle,
  busy: () => boolean,
  stopAgents: () => Promise<void>,
  forget: () => Promise<void>,
): IdleWatch {
  const watch = new IdleWatch(
    settings,
    idle,
    busy,
    async (reason) => {
      await stopAgents();
      await forget();
      hub.broadcast({ type: "signout.done", data: { reason, minutes: settings.minutes } });
    },
    (seconds) => hub.broadcast({ type: "signout.warning", data: { seconds } }),
  );
  watch.start();
  return watch;
}
