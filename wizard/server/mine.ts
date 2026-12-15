// My notes: project context that stays on this PC and never goes into git. They live in the Wizard's own folder (userData/context/<repo key>/
// <project>/*.md, where the key is a short hash of the repo path), so two checkouts of one repo keep their own notes. Set the root once at start.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

let root: string | undefined;

export function setMineRoot(dir: string | undefined): void {
  root = dir;
}

export function mineDir(repo: string, project: string): string | undefined {
  if (!root) return undefined;
  const key = createHash("sha256").update(resolve(repo)).digest("hex").slice(0, 12);
  return join(root, "context", key, project);
}

export function readMine(repo: string, project: string): { path: string; text: string }[] {
  const dir = mineDir(repo, project);
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => ({ path: f, text: readFileSync(join(dir, f), "utf8") }));
}
