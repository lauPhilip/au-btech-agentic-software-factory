// `factory secrets [range]`: looks for keys and tokens in every line that a commit in the range adds, not only in the last version of each
// file, because a key that one commit adds and a later one removes is still in the branch history that a push sends. The added lines of each
// commit and file go to a temp folder under the file's own name (rules depend on it, like .env or id_rsa) and secretlint scans them with its
// recommended rules, through a pinned npx, so a PC needs Node only. secretlint masks the secret in its report. Findings point back to the
// commit, file and line. See rules/security.md and factory/security.yaml.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Violation } from "../checks/commits.js";
import { readSecurity, skipped } from "./config.js";

export interface Added {
  commit: string;
  file: string;
  lines: number[];
  text: string[];
}

interface Report {
  filePath: string;
  messages: { message: string; ruleId?: string; loc?: { start?: { line?: number } } }[];
}

const CHUNK = 50;
const TOOL = /^(@[\w.-]+\/)?[\w.-]+@[\w.-]+$/;

export function parsePatch(patch: string): Added[] {
  const out: Added[] = [];
  let commit = "";
  let current: Added | undefined;
  let removed = 0;
  let added = 0;
  let line = 0;
  for (const raw of patch.split("\n")) {
    if (raw.startsWith("\0")) {
      commit = raw.slice(1).trim();
      current = undefined;
      added = removed = 0;
    } else if (added > 0 || removed > 0) {
      if (raw.startsWith("+") && added > 0 && current) {
        current.lines.push(line++);
        current.text.push(raw.slice(1));
        added--;
      } else if (raw.startsWith("-") && removed > 0) removed--;
    } else if (raw.startsWith("diff --git ")) current = undefined;
    else if (raw.startsWith("+++ b/")) {
      current = { commit, file: raw.slice(6), lines: [], text: [] };
      out.push(current);
    } else {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
      if (hunk) {
        removed = Number(hunk[1] ?? 1);
        line = Number(hunk[2]);
        added = Number(hunk[3] ?? 1);
      }
    }
  }
  return out.filter((a) => a.text.length > 0);
}

function readAdded(range: string, root = "."): Added[] {
  const span = range.includes("..") ? range.replace(/\.{3}/, "..") : `${range}..HEAD`;
  const args = ["-C", root, "-c", "core.quotepath=false", "log", "--reverse", "--no-merges", "--format=%x00%H", "-p", "-U0", "--no-color"];
  const patch = execFileSync("git", [...args, "--no-renames", "--no-ext-diff", "--diff-filter=AM", span], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return parsePatch(patch);
}

const safeName = (file: string) => (file.split("/").pop() ?? "file").replace(/[^\w.-]/g, "_");

export function toViolations(reports: Report[], files: Map<string, Added>): Violation[] {
  return reports.flatMap((r) => {
    const added = files.get(resolve(r.filePath));
    if (!added) return [];
    return r.messages.map((m) => {
      const at = added.lines[(m.loc?.start?.line ?? 1) - 1] ?? added.lines[0];
      return { sha: added.commit, rule: "secret", detail: `${added.file}:${at} ${m.message}` };
    });
  });
}

const NPX = ["node_modules/npm/bin/npx-cli.js", "../lib/node_modules/npm/bin/npx-cli.js"]
  .map((p) => join(dirname(process.execPath), p))
  .find((p) => existsSync(p));

function scan(tool: string, paths: string[], cwd: string): Report[] {
  const args = ["-y", tool, "--format", "json", "--no-glob", "--no-gitignore", "--no-color", ...paths];
  const options = { cwd, encoding: "utf8" as const, maxBuffer: 64 * 1024 * 1024, windowsHide: true };
  const run = NPX
    ? spawnSync(process.execPath, [NPX, ...args], options)
    : spawnSync(["npx", ...args].map((s) => `"${s}"`).join(" "), { ...options, shell: true });
  try {
    return JSON.parse(run.stdout) as Report[];
  } catch {
    const why = `${run.stderr ?? ""}${run.error?.message ?? ""}`.trim().split("\n")[0] || `exit code ${run.status}`;
    throw new Error(`${tool} did not run: ${why}. It needs Node and, the first time, the npm registry.`);
  }
}

export function checkSecrets(range: string, root = "."): Violation[] {
  const { tool, skip } = readSecurity(root).secrets;
  if (!TOOL.test(tool)) throw new Error(`secrets.tool in factory/security.yaml must be a pinned package like secretlint@14.1.0, not "${tool}"`);
  const added = readAdded(range, root).filter((a) => !skipped(a.file, skip));
  if (added.length === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), "factory-secrets-"));
  try {
    const files = new Map<string, Added>();
    added.forEach((a, i) => {
      const path = join(dir, String(i), safeName(a.file));
      mkdirSync(join(dir, String(i)));
      writeFileSync(path, a.text.join("\n") + "\n");
      files.set(resolve(path), a);
    });
    const paths = [...files.keys()];
    const reports: Report[] = [];
    for (let i = 0; i < paths.length; i += CHUNK) reports.push(...scan(tool, paths.slice(i, i + CHUNK), root));
    return toViolations(reports, files);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
