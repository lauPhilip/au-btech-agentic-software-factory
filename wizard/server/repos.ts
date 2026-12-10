// Which repo the Wizard opens: the --repo flag, else the current folder when run from a checkout, else the last repo you used.
// The recent list lives in the Wizard's own folder on this machine (up to 5, newest first) and drops folders that are gone or are not factory repos.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const MAX_RECENT = 5;

export function isFactoryRepo(path: string): boolean {
  const factory = join(path, "factory");
  return existsSync(factory) && statSync(factory).isDirectory();
}

export function readRecent(file: string): string[] {
  if (!existsSync(file)) return [];
  const saved = JSON.parse(readFileSync(file, "utf8")) as { repos?: unknown };
  const repos = Array.isArray(saved.repos) ? saved.repos.filter((r): r is string => typeof r === "string") : [];
  return repos.filter(isFactoryRepo);
}

export function addRecent(file: string, repo: string): string[] {
  const path = resolve(repo);
  const repos = [path, ...readRecent(file).filter((r) => resolve(r) !== path)].slice(0, MAX_RECENT);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ repos }, null, 2));
  return repos;
}

export function startRepo(flag: string | undefined, cwd: string, packaged: boolean, file: string): string | undefined {
  if (flag) return resolve(flag);
  if (!packaged && isFactoryRepo(cwd)) return resolve(cwd);
  return readRecent(file)[0];
}
