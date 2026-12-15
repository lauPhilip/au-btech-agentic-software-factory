// Test selection for the inner loop: finds the test files that import a changed file, directly or through other files, like Vitest's `related`.
// Changes to package files, lock files or config make the whole suite run, since any test may depend on them.
// Red then green (redgreen.ts) uses the same import walk to find tests whose imports are missing on the base commit.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

const IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;
const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", ".jsx", "/index.ts", "/index.js"];
const TEST_FILE = /(^|\/)(test|tests|__tests__)\/.+\.[cm]?[jt]sx?$|\.(test|spec)\.[cm]?[jt]sx?$/;
const EVERYTHING = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|tsconfig[^/]*\.json|[^/]*\.config\.[cm]?[jt]s)$|^factory\/wizard\.yaml$/;

function git(cwd: string, ...args: string[]): string[] {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

export function changedFiles(worktree: string, base: string): string[] {
  return [...new Set([...git(worktree, "diff", "--name-only", base), ...git(worktree, "ls-files", "--others", "--exclude-standard")])];
}

export function globToRegExp(glob: string): RegExp {
  const body = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/?/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0000/g, "(?:.*/)?");
  return new RegExp(`^${body}$`);
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function resolveImport(worktree: string, from: string, spec: string): string | undefined {
  const target = posix.join(posix.dirname(from), spec);
  const stem = target.replace(/\.[cm]?js$/, "");
  return [target, ...EXTENSIONS.map((e) => stem + e)].find((c) => isFile(join(worktree, c)));
}

export function missingImports(worktree: string, file: string): string[] {
  const path = join(worktree, file);
  if (!isFile(path)) return [];
  return [...readFileSync(path, "utf8").matchAll(IMPORT)].map((m) => m[1]).filter((spec) => !resolveImport(worktree, file, spec));
}

export const isTestFile = (file: string, tests?: string): boolean => (tests ? globToRegExp(tests) : TEST_FILE).test(file);

export function imports(worktree: string, file: string): string[] {
  const path = join(worktree, file);
  if (!isFile(path)) return [];
  return [...readFileSync(path, "utf8").matchAll(IMPORT)].map((m) => resolveImport(worktree, file, m[1])).filter((f): f is string => Boolean(f));
}

export function needsAll(changed: string[]): boolean {
  return changed.some((f) => EVERYTHING.test(f));
}

export function relatedTests(worktree: string, changed: string[], tests?: string): string[] {
  const all = git(worktree, "ls-files", "--cached", "--others", "--exclude-standard").filter((f) => isTestFile(f, tests) && isFile(join(worktree, f)));
  const touched = new Set(changed);
  const graph = new Map<string, string[]>();
  const edges = (file: string) => graph.get(file) ?? graph.set(file, imports(worktree, file)).get(file)!;
  return [...new Set(all)].filter((test) => {
    const seen = new Set<string>();
    const queue = [test];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (touched.has(file)) return true;
      queue.push(...edges(file));
    }
    return false;
  });
}
