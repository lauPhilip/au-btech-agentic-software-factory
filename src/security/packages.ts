// Rules for the npm packages a change adds (`factory packages [range]`, see lockfile.ts for how they are found and rules/security.md for why).
// Each new name@version must come from an allowed registry, use an allowed licence, have no known holes in OSV, exist on the registry and
// be at least min_age_days old. A new direct dependency also needs min_weekly_downloads, so a typo or a made-up name stands out. A reviewed
// allow entry skips the rules for one package. Lookups go through the Lookup interface; webLookup asks the real services, and
// FACTORY_OSV_URL, FACTORY_NPM_URL and FACTORY_DOWNLOADS_URL point it elsewhere, such as a company mirror or a test server.
import type { Violation } from "../checks/commits.js";
import type { Allow, PackagesConfig } from "./config.js";
import type { NewPackage } from "./lockfile.js";

export interface Lookup {
  holes(pkgs: NewPackage[]): Promise<string[][]>;
  published(name: string, version: string): Promise<string | undefined>;
  downloads(name: string): Promise<number>;
}

const DAY = 24 * 60 * 60 * 1000;
const AT_ONCE = 8;
const BATCH = 500;

async function call(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new Error(`could not reach ${new URL(url).host}: ${(err as Error).message}`);
  }
}

async function json<T>(url: string, init?: RequestInit, missing?: T): Promise<T> {
  const res = await call(url, init);
  if (res.status === 404 && missing !== undefined) return missing;
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status} for ${new URL(url).pathname}`);
  return (await res.json()) as T;
}

export function webLookup(env: NodeJS.ProcessEnv = process.env): Lookup {
  const osv = (env.FACTORY_OSV_URL ?? "https://api.osv.dev").replace(/\/$/, "");
  const npm = (env.FACTORY_NPM_URL ?? "https://registry.npmjs.org").replace(/\/$/, "");
  const dl = (env.FACTORY_DOWNLOADS_URL ?? "https://api.npmjs.org").replace(/\/$/, "");
  const docs = new Map<string, Promise<{ time?: Record<string, string> }>>();
  return {
    async holes(pkgs) {
      const out: string[][] = [];
      for (let i = 0; i < pkgs.length; i += BATCH) {
        const queries = pkgs.slice(i, i + BATCH).map((p) => ({ package: { name: p.name, ecosystem: "npm" }, version: p.version }));
        const body = JSON.stringify({ queries });
        const res = await json<{ results?: { vulns?: { id: string }[] }[] }>(`${osv}/v1/querybatch`, { method: "POST", body });
        out.push(...queries.map((_, j) => (res.results?.[j]?.vulns ?? []).map((v) => v.id)));
      }
      return out;
    },
    async published(name, version) {
      if (!docs.has(name)) docs.set(name, json<{ time?: Record<string, string> }>(`${npm}/${encodeURIComponent(name).replace(/^%40/, "@")}`, undefined, {}));
      return (await docs.get(name)!).time?.[version];
    },
    async downloads(name) {
      return (
        (
          await json<{ downloads?: number }>(
            `${dl}/downloads/point/last-week/${name.split("/").map(encodeURIComponent).join("/").replace(/^%40/, "@")}`,
            undefined,
            {},
          )
        ).downloads ?? 0
      );
    },
  };
}

export function licenceOk(license: string | undefined, allowed: string[]): boolean {
  if (!license) return false;
  const ids = (s: string) =>
    s
      .replace(/[()]/g, " ")
      .split(/\s+(?:AND|OR)\s+/)
      .map((x) => x.trim());
  if (/\sAND\s/.test(license) && !/\sOR\s/.test(license)) return ids(license).every((id) => allowed.includes(id));
  return ids(license).some((id) => allowed.includes(id));
}

export function checkAllow(entries: Allow[], now: string): Violation[] {
  return entries.flatMap((a, i) => {
    const v = (detail: string) => ({ sha: `factory/security.yaml allow #${i + 1}`, rule: "package-allow", detail });
    const out: Violation[] = [];
    if (typeof a.package !== "string" || !a.package.trim() || /[*?]/.test(a.package)) out.push(v("name one package, like left-pad or left-pad@1.3.0"));
    if (typeof a.reason !== "string" || a.reason.trim().split(/\s+/).length < 4) out.push(v("give a reason of at least 4 words"));
    if (typeof a.owner !== "string" || !a.owner.trim()) out.push(v("add an owner"));
    const by: unknown = a.review_by;
    const date = by instanceof Date ? by.toISOString().slice(0, 10) : String(by ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) out.push(v("add review_by as a date like 2027-06-15"));
    else if (date < now) out.push(v(`review_by ${date} has passed; look at it again`));
    return out;
  });
}

async function inGroups<T, R>(items: T[], each: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(each))));
  return out;
}

const allowed = (p: NewPackage, entries: Allow[]) => entries.some((a) => a.package === p.name || a.package === `${p.name}@${p.version}`);
const hostOf = (url: string) => (/^https?:\/\//.test(url) ? new URL(url).host : url.split(":")[0]);

export async function checkPackages(found: NewPackage[], config: PackagesConfig, lookup: Lookup, now = new Date()): Promise<Violation[]> {
  const out = checkAllow(config.allow, now.toISOString().slice(0, 10));
  const pkgs = found.filter((p) => !allowed(p, config.allow));
  if (pkgs.length === 0) return out;
  const v = (p: NewPackage, rule: string, detail: string) => out.push({ sha: p.lockfile, rule, detail: `${p.name}@${p.version} ${detail}` });
  const fromRegistry = pkgs.filter((p) => {
    if (!p.resolved || config.registries.includes(hostOf(p.resolved))) return true;
    v(p, "package-source", `comes from ${p.resolved.split("#")[0]}, not from ${config.registries.join(" or ")}`);
    return false;
  });
  for (const p of pkgs)
    if (!licenceOk(p.license, config.licences)) v(p, "package-licence", `has licence ${p.license ?? "(none in the lockfile)"}, not on the list`);
  const holes = await lookup.holes(pkgs);
  pkgs.forEach((p, i) => holes[i]?.length && v(p, "package-hole", `has known holes: ${holes[i].map((id) => `https://osv.dev/vulnerability/${id}`).join(" ")}`));
  const times = await inGroups(fromRegistry, (p) => lookup.published(p.name, p.version));
  fromRegistry.forEach((p, i) => {
    const at = times[i];
    if (!at) v(p, "package-missing", "is not on the npm registry; check the name");
    else {
      const days = Math.floor((now.getTime() - Date.parse(at)) / DAY);
      if (days < config.min_age_days) v(p, "package-age", `was published ${days} day(s) ago; wait ${config.min_age_days} days or add a reviewed allow entry`);
    }
  });
  const direct = fromRegistry.filter((x) => x.direct);
  const counts = await inGroups(direct, (p) => lookup.downloads(p.name));
  direct.forEach((p, i) => {
    if (counts[i] < config.min_weekly_downloads) v(p, "package-downloads", `had ${counts[i]} downloads last week; check it is the package you meant`);
  });
  return out;
}
