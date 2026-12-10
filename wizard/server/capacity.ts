// Thread capacity for the Wizard: at most max_threads agent threads run at once per install, set in factory/wizard.yaml. A thread past
// the limit waits as queued and starts when a running thread closes, oldest first. Each start resolves with how long the thread waited,
// or with -1 when the thread was closed before it got a slot.
export interface Slot {
  queued: boolean;
  ready: Promise<number>;
}

interface Waiter {
  id: string;
  since: number;
  go: (waited: number) => void;
}

export function readMax(raw: unknown, fallback = 3): number {
  const value = Number(raw ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export class Slots {
  private readonly running = new Set<string>();
  private readonly waiting: Waiter[] = [];

  constructor(
    readonly max: number,
    private readonly now: () => number = Date.now,
  ) {}

  take(id: string): Slot {
    if (this.running.size < this.max) {
      this.running.add(id);
      return { queued: false, ready: Promise.resolve(0) };
    }
    const ready = new Promise<number>((go) => this.waiting.push({ id, since: this.now(), go }));
    return { queued: true, ready };
  }

  release(id: string): void {
    const index = this.waiting.findIndex((w) => w.id === id);
    if (index >= 0) {
      this.waiting.splice(index, 1)[0].go(-1);
      return;
    }
    if (!this.running.delete(id)) return;
    const next = this.waiting.shift();
    if (!next) return;
    this.running.add(next.id);
    next.go(this.now() - next.since);
  }

  position(id: string): number {
    return this.waiting.findIndex((w) => w.id === id) + 1;
  }

  get counts(): { running: number; queued: number } {
    return { running: this.running.size, queued: this.waiting.length };
  }
}
