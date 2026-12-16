// Update check for the Wizard: asks GitHub for the latest release at start and once a day, and tells the UI when it is newer than this
// version. It only tells: Download opens the release page in the browser, and nothing is downloaded or installed here (auto-update is #195).
// It runs in the installed app, or wherever FACTORY_WIZARD_UPDATE_URL points it at another server (feature tests). FACTORY_WIZARD_UPDATES=off,
// or the switch on the Settings page, turns it off. The switch and a skipped version are kept in updates.json in the app's data folder.
// The Microsoft Store build never checks, since the Store updates it (process.windowsStore, or FACTORY_WIZARD_STORE=1 in feature tests).
// Drafts, pre-releases and tags that are not x.y.z are ignored. Offline, blocked or rate-limited checks say nothing and keep the last answer.
import { readFileSync, writeFileSync } from "node:fs";
import type { Hub } from "./hub.ts";

const RELEASES = "https://api.github.com/repos/lauPhilip/au-btech-agentic-software-factory/releases/latest";
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_NOTES = 5;

export interface Release {
  version: string;
  url: string;
  notes: string[];
}

export interface UpdateView {
  current: string;
  allowed: boolean;
  why?: string;
  on: boolean;
  latest?: Release;
  skipped?: string;
}

export interface UpdateSource {
  url?: string;
  env?: string;
  packaged: boolean;
  store?: boolean;
}

interface Saved {
  off?: boolean;
  skip?: string;
}

type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export function parseVersion(tag: string): number[] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  return match ? match.slice(1).map(Number) : undefined;
}

export function newer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

export function readNotes(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((line) => /^\s*[-*]\s+(.+)$/.exec(line)?.[1])
    .filter((line): line is string => !!line)
    .map((line) =>
      line
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/[*_`]/g, "")
        .trim(),
    )
    .slice(0, MAX_NOTES);
}

export function toRelease(raw: unknown): Release | undefined {
  const r = raw as { tag_name?: unknown; html_url?: unknown; body?: unknown; draft?: unknown; prerelease?: unknown } | undefined;
  if (!r || r.draft || r.prerelease || typeof r.tag_name !== "string" || typeof r.html_url !== "string") return undefined;
  const version = parseVersion(r.tag_name)?.join(".");
  if (!version || !r.html_url.startsWith("https://")) return undefined;
  return { version, url: r.html_url, notes: readNotes(typeof r.body === "string" ? r.body : "") };
}

export async function latestRelease(get: Fetch, url: string): Promise<Release | undefined> {
  try {
    const response = await get(url);
    return response.ok ? toRelease(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

export function checkAllowed(source: UpdateSource): { allowed: boolean; why?: string } {
  if (source.store) return { allowed: false, why: "The Microsoft Store keeps this app up to date." };
  if (source.env === "off") return { allowed: false, why: "Turned off on this computer (FACTORY_WIZARD_UPDATES=off)." };
  if (!source.packaged && !source.url) return { allowed: false, why: "Checks run in the installed app. From a checkout, update with git pull." };
  return { allowed: true };
}

export class Updates {
  private latest?: Release;
  private readonly allowed: { allowed: boolean; why?: string };

  constructor(
    private readonly file: string,
    private readonly current: string,
    source: UpdateSource,
    private readonly get: Fetch = (url) => fetch(url, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10_000) }),
    private readonly url = source.url ?? RELEASES,
  ) {
    this.allowed = checkAllowed(source);
  }

  view(): UpdateView {
    const saved = this.saved();
    const latest = this.latest && newer(this.latest.version, this.current) ? this.latest : undefined;
    return { current: this.current, ...this.allowed, on: this.allowed.allowed && !saved.off, latest, skipped: saved.skip };
  }

  async check(): Promise<UpdateView> {
    if (this.view().on) this.latest = (await latestRelease(this.get, this.url)) ?? this.latest;
    return this.view();
  }

  setOn(on: boolean): void {
    this.save({ ...this.saved(), off: !on });
  }

  skip(version: string): void {
    this.save({ ...this.saved(), skip: version });
  }

  private saved(): Saved {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as Saved;
    } catch {
      return {};
    }
  }

  private save(saved: Saved): void {
    writeFileSync(this.file, JSON.stringify(saved, null, 2));
  }
}

export function registerUpdates(hub: Hub, updates: Updates, every = DAY_MS): () => void {
  const tell = (data: UpdateView) => hub.broadcast({ type: "update", data });
  const check = () => void updates.check().then(tell);
  hub.on("update.get", (_e, reply) => reply({ type: "update", data: updates.view() }));
  hub.on("update.set", (event) => {
    updates.setOn((event.data as { on?: unknown } | undefined)?.on === true);
    check();
  });
  hub.on("update.skip", (event) => {
    const version = (event.data as { version?: unknown } | undefined)?.version;
    if (typeof version === "string") updates.skip(version);
    tell(updates.view());
  });
  check();
  const timer = setInterval(check, every);
  timer.unref?.();
  return () => clearInterval(timer);
}
