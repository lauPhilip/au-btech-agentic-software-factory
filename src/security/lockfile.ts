// Finds the npm packages a change adds, for `factory packages [range]`: every package-lock.json or npm-shrinkwrap.json the range changes is
// read at the base (where the branch left main) and at HEAD, and each name@version that is only at HEAD is new. A new name in the
// package.json next to the lockfile is a new direct dependency. Lockfile versions 2 and 3 give each package's licence and source; version 1 gives the source only.
import { execFileSync } from "node:child_process";
import { dirname, posix } from "node:path";

export interface NewPackage {
  name: string;
  version: string;
  lockfile: string;
  resolved?: string;
  license?: string;
  direct: boolean;
}

type Entry = { version?: string; resolved?: string; license?: string; link?: boolean; inBundle?: boolean; name?: string; dependencies?: Record<string, Entry> };
type Found = Omit<NewPackage, "lockfile" | "direct">;

const LOCKFILE = /(^|\/)(package-lock|npm-shrinkwrap)\.json$/;

function fromV1(deps: Record<string, Entry> | undefined, out: Map<string, Found>): void {
  for (const [name, e] of Object.entries(deps ?? {})) {
    if (e.version && !e.inBundle) out.set(`${name}@${e.version}`, { name, version: e.version, resolved: e.resolved });
    fromV1(e.dependencies, out);
  }
}

export function lockPackages(text: string): Map<string, Found> {
  const out = new Map<string, Found>();
  if (!text.trim()) return out;
  const lock = JSON.parse(text) as { packages?: Record<string, Entry>; dependencies?: Record<string, Entry> };
  if (!lock.packages) {
    fromV1(lock.dependencies, out);
    return out;
  }
  for (const [path, e] of Object.entries(lock.packages)) {
    const at = path.lastIndexOf("node_modules/");
    if (at < 0 || e.link || e.inBundle || !e.version) continue;
    const name = e.name ?? path.slice(at + "node_modules/".length);
    out.set(`${name}@${e.version}`, { name, version: e.version, resolved: e.resolved, license: e.license });
  }
  return out;
}

function directDeps(text: string): Set<string> {
  if (!text.trim()) return new Set();
  const pkg = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
  const groups = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  return new Set(groups.flatMap((g) => Object.keys(pkg[g] ?? {})));
}

export function diffPackages(lockfile: string, before: { lock: string; pkg: string }, after: { lock: string; pkg: string }): NewPackage[] {
  const old = lockPackages(before.lock);
  const wasDirect = directDeps(before.pkg);
  const isDirect = directDeps(after.pkg);
  return [...lockPackages(after.lock)]
    .filter(([key]) => !old.has(key))
    .map(([, p]) => ({ ...p, lockfile, direct: isDirect.has(p.name) && !wasDirect.has(p.name) }));
}

export function newPackages(range: string, root = "."): NewPackage[] {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const [from, to = "HEAD"] = range.split(/\.{2,3}/);
  const base = git("merge-base", from, to || "HEAD").trim();
  const head = to || "HEAD";
  const show = (ref: string, path: string) => {
    try {
      return git("show", `${ref}:${path}`);
    } catch {
      return "";
    }
  };
  const changed = git("diff", "--name-only", "--diff-filter=AM", `${base}..${head}`)
    .split("\n")
    .filter((f) => LOCKFILE.test(f));
  return changed.flatMap((lockfile) => {
    const pkg = posix.join(dirname(lockfile).replace(/\\/g, "/"), "package.json");
    return diffPackages(lockfile, { lock: show(base, lockfile), pkg: show(base, pkg) }, { lock: show(head, lockfile), pkg: show(head, pkg) });
  });
}
