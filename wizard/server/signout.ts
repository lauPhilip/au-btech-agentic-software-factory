// Sign-out after idle time: when nobody has used the computer for sign_out_after_minutes, or the screen locks (sign_out_on_lock), the Wizard
// stops every agent, deletes its own agent logins and forgets typed API keys. It warns two minutes before. 0 minutes turns it off.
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

  constructor(
    private readonly settings: SignOutSettings,
    private readonly idle: Idle,
    private readonly signOut: (reason: "idle" | "lock") => Promise<void>,
    private readonly warn: (seconds: number) => void,
  ) {}

  start(): void {
    const limit = this.settings.minutes * 60;
    if (limit > 0) {
      const tick = Math.max(250, Math.min(15_000, (limit * 1000) / 4));
      this.timer = setInterval(() => void this.check(), tick);
    }
    if (this.settings.onLock) this.idle.onLock(() => void this.fire("lock"));
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async check(): Promise<void> {
    const limit = this.settings.minutes * 60;
    const idle = this.idle.seconds();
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

export function registerSignOut(hub: Hub, settings: SignOutSettings, idle: Idle, stopAgents: () => Promise<void>, forget: () => void): IdleWatch {
  const watch = new IdleWatch(
    settings,
    idle,
    async (reason) => {
      await stopAgents();
      forget();
      hub.broadcast({ type: "signout.done", data: { reason, minutes: settings.minutes } });
    },
    (seconds) => hub.broadcast({ type: "signout.warning", data: { seconds } }),
  );
  watch.start();
  return watch;
}
