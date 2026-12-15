// Screenshots for the Verify station: when a thread changes UI files, start the app at the base commit and at the thread's commit, open each
// page from factory/wizard.yaml at each width, and save PNGs and console errors under .factory/wizard/evidence/<thread>/. The capture itself
// is passed in (a hidden Electron window in the Wizard), so this file has no Electron code and a shared runner could pass its own.
// sessions.ts calls shootLater when a person presses Verify.
// The UI gets each shot as a data URL; the log keeps only the paths. storyboard.ts reuses its app start and wait helpers.
// A side starts the app only once nothing answers at the URL, so it never shoots the other side's app while that one still stops.
// Every wait has a limit (wait_seconds, and at most 15 s for the old app to stop), and so does each capture, so a stuck page or a hidden
// window that never paints ends as an error in the record, never as a silent hang.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { changedFiles } from "./related.ts";
import type { Play } from "./storyboard.ts";

export interface ShotsConfig {
  start: string;
  url: string;
  pages: string[];
  widths: number[];
  ui: string[];
  waitSeconds: number;
}

export type Capture = ((url: string, width: number) => Promise<{ png: Buffer; console: string[] }>) & { play?: Play };

export interface Shot {
  side: "before" | "after";
  page: string;
  width: number;
  path: string;
  console: string[];
}

export interface ShotsRecord {
  base: string;
  commit: string;
  folder: string;
  shots: Shot[];
  errors: string[];
}

export interface ShotsJob {
  repo: string;
  worktrees: string;
  config: ShotsConfig;
  base: string;
  commit: string;
  worktree: string;
  thread: string;
  capture: Capture;
}

const UI = ["**/*.html", "**/*.css", "**/*.scss", "**/*.tsx", "**/*.jsx", "**/*.vue", "**/*.svelte", "**/*.cshtml", "**/*.razor"];

export function readShots(raw: unknown): ShotsConfig | undefined {
  if (raw === undefined || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.start !== "string" || typeof r.url !== "string") throw new Error("screenshots in factory/wizard.yaml needs start and url");
  const list = (v: unknown, fallback: string[]) => (Array.isArray(v) && v.length > 0 ? v.map(String) : fallback);
  return {
    start: r.start,
    url: r.url.replace(/\/$/, ""),
    pages: list(r.pages, ["/"]),
    widths: list(r.widths, ["1280", "375"]).map(Number),
    ui: list(r.ui, UI),
    waitSeconds: Number(r.wait_seconds ?? 60),
  };
}

export const touchesUi = (files: string[], ui: string[]) => files.some((f) => ui.some((g) => matchesGlob(f, g)));

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slug = (page: string) => page.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";

async function answers(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

export async function waitFree(url: string, seconds: number): Promise<void> {
  const until = Date.now() + Math.min(seconds, 15) * 1000;
  while (await answers(url)) {
    if (Date.now() > until) throw new Error(`something else still answers at ${url}`);
    await pause(300);
  }
}

export async function waitUp(url: string, seconds: number): Promise<void> {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(2000) });
      return;
    } catch {
      await pause(300);
    }
  }
  throw new Error(`the app did not answer at ${url} within ${seconds}s`);
}

function limit<T>(work: Promise<T>, seconds: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>(
    (_, reject) => (timer = setTimeout(() => reject(new Error(`the capture of ${what} did not finish within ${seconds}s`)), seconds * 1000)),
  );
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export function serve(command: string, cwd: string): () => void {
  const windows = process.platform === "win32";
  const child = spawn(command, { cwd, shell: true, stdio: "ignore", detached: !windows });
  return () => {
    try {
      if (windows) execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-child.pid!, "SIGTERM");
    } catch {
      child.kill();
    }
  };
}

async function shootSide(side: Shot["side"], cwd: string, job: ShotsJob, folder: string): Promise<{ shots: Shot[]; error?: string }> {
  try {
    await waitFree(job.config.url, job.config.waitSeconds);
  } catch (err) {
    return { shots: [], error: `${side}: ${(err as Error).message}` };
  }
  const stop = serve(job.config.start, cwd);
  try {
    await waitUp(job.config.url, job.config.waitSeconds);
    const shots: Shot[] = [];
    for (const page of job.config.pages) {
      for (const width of job.config.widths) {
        const { png, console } = await limit(job.capture(job.config.url + page, width), job.config.waitSeconds, `${page} at ${width}px`);
        const path = join(folder, `${side}-${slug(page)}-${width}.png`);
        writeFileSync(path, png);
        shots.push({ side, page, width, path, console });
      }
    }
    return { shots };
  } catch (err) {
    return { shots: [], error: `${side}: ${(err as Error).message}` };
  } finally {
    stop();
    await pause(500);
  }
}

export async function verifyShots(job: ShotsJob): Promise<ShotsRecord | undefined> {
  if (!touchesUi(changedFiles(job.worktree, job.base), job.config.ui)) return undefined;
  const folder = join(job.repo, ".factory/wizard/evidence", job.thread);
  mkdirSync(folder, { recursive: true });
  const before = join(job.repo, job.worktrees, `shots-${job.base.slice(0, 7)}-${job.thread.slice(0, 6)}`);
  execFileSync("git", ["-C", job.repo, "worktree", "add", "--detach", before, job.base], { stdio: "pipe" });
  const sides = [await shootSide("before", before, job, folder)];
  execFileSync("git", ["-C", job.repo, "worktree", "remove", "--force", before], { stdio: "pipe" });
  sides.push(await shootSide("after", job.worktree, job, folder));
  return {
    base: job.base,
    commit: job.commit,
    folder,
    shots: sides.flatMap((s) => s.shots),
    errors: sides.flatMap((s) => (s.error ? [s.error] : [])),
  };
}

export function shootLater(job: ShotsJob, report: (data: ShotsRecord) => void): void {
  void verifyShots(job)
    .catch((err: Error): ShotsRecord => ({ base: job.base, commit: job.commit, folder: "", shots: [], errors: [err.message] }))
    .then((data) => data && report(data));
}

export function withImages(record: ShotsRecord): ShotsRecord & { shots: (Shot & { src: string })[] } {
  const src = (path: string) => (existsSync(path) ? `data:image/png;base64,${readFileSync(path).toString("base64")}` : "");
  return { ...record, shots: record.shots.map((s) => ({ ...s, src: src(s.path) })) };
}
