// Share in the Context box: puts the project's context changes (the brief, notes, project.yaml and changed context files) up for review with
// the user's own git and gh sign-in. It opens a small issue, commits the changed files on top of the default branch in 2 to 3 file commits
// (rules/commits.md), pushes a context/<project>-<issue> branch and opens a draft pull request that closes the issue. Your checkout, branch and
// index are not touched: the commits are built in a temporary index. My notes never leave this PC. One file alone, or more than 8, is refused.
import { execFile } from "node:child_process";
import { rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDocument } from "yaml";

export type Exec = (cmd: "git" | "gh", args: string[], env?: Record<string, string>) => Promise<{ code: number; out: string }>;
export interface Shared {
  issue: string;
  pr: string;
  files: string[];
}

export const execIn =
  (repo: string): Exec =>
  (cmd, args, env = {}) =>
    new Promise((done) => {
      execFile(cmd, args, { cwd: repo, env: { ...process.env, ...env }, timeout: 60_000, windowsHide: true }, (err, stdout, stderr) =>
        done({ code: err ? 1 : 0, out: err ? `${stderr || stdout || err.message}` : stdout }),
      );
    });

async function must(exec: Exec, what: string, cmd: "git" | "gh", args: string[], env?: Record<string, string>): Promise<string> {
  const { code, out } = await exec(cmd, args, env);
  if (code !== 0) throw new Error(`${what} failed: ${out.trim().split("\n")[0]}`);
  return out.trim();
}

export function chunks<T>(list: T[]): T[][] {
  const out: T[][] = [];
  let rest = list;
  while (rest.length > 0) {
    const size = rest.length === 4 ? 2 : Math.min(3, rest.length);
    out.push(rest.slice(0, size));
    rest = rest.slice(size);
  }
  return out;
}

async function changedContext(repo: string, project: string, exec: Exec): Promise<string[]> {
  const yaml = parseDocument(readFileSync(join(repo, "factory/projects", project, "project.yaml"), "utf8")).toJS() ?? {};
  const paths = [`factory/projects/${project}/`, ...((yaml.context_files ?? []) as string[])];
  const { code, out } = await exec("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...paths]);
  if (code !== 0) throw new Error(`git status failed: ${out.trim()}`);
  const entries = out.split("\0");
  const files: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.length < 4) continue;
    files.push(e.slice(3));
    if (/^[RC]/.test(e)) i++;
  }
  return [...new Set(files)].sort();
}

export async function shareContext(repo: string, project: string, exec: Exec = execIn(repo)): Promise<Shared> {
  const files = await changedContext(repo, project, exec);
  if (files.length === 0) throw new Error("the context has no changes since the last commit");
  if (files.length === 1) throw new Error(`only ${files[0]} changed; each commit takes 2 to 3 files, so change one more item (or Mark reviewed) first`);
  if (files.length > 8) throw new Error(`${files.length} files changed; a pull request takes at most 8, so commit some yourself first`);
  const name = (await exec("git", ["config", "user.name"])).out.trim();
  const email = (await exec("git", ["config", "user.email"])).out.trim();
  if (!name || !email) throw new Error("set git user.name and user.email first");
  const head = await must(exec, "Finding the default branch", "git", ["ls-remote", "--symref", "origin", "HEAD"]);
  const base = /ref: refs\/heads\/(\S+)\s+HEAD/.exec(head)?.[1];
  if (!base) throw new Error("origin has no default branch");
  await must(exec, "git fetch", "git", ["fetch", "-q", "origin", base]);
  let parent = await must(exec, "git rev-parse", "git", ["rev-parse", "FETCH_HEAD"]);
  const list = files.map((f) => `- \`${f}\``).join("\n");
  const issue = await must(exec, "Opening the issue", "gh", [
    "issue",
    "create",
    "--title",
    `Project context: ${project}`,
    "--body",
    `Context changes for the ${project} project, shared from Factory Wizard:\n\n${list}`,
  ]);
  const number = /\/issues\/(\d+)/.exec(issue)?.[1];
  if (!number) throw new Error(`gh gave no issue link: ${issue}`);
  const index = { GIT_INDEX_FILE: join(tmpdir(), `factory-share-${process.pid}-${Date.now()}`) };
  try {
    await must(exec, "git read-tree", "git", ["read-tree", parent], index);
    for (const [i, part] of chunks(files).entries()) {
      await must(exec, "git add", "git", ["add", "-A", "--", ...part], index);
      const tree = await must(exec, "git write-tree", "git", ["write-tree"], index);
      const message = `(docs): ${project} project context${i > 0 ? `, part ${i + 1}` : ""} (#${number})\n\nCo-authored-by: ${name} <${email}>`;
      parent = await must(exec, "git commit-tree", "git", ["commit-tree", tree, "-p", parent, "-m", message], index);
    }
  } finally {
    rmSync(index.GIT_INDEX_FILE, { force: true });
  }
  const branch = `context/${project}-${number}`;
  await must(exec, "git push", "git", ["push", "-q", "origin", `${parent}:refs/heads/${branch}`]);
  const body = `Closes #${number}\n\nContext changes for the ${project} project, shared from Factory Wizard:\n\n${list}`;
  const pr = await must(exec, "Opening the draft pull request", "gh", [
    "pr",
    "create",
    "--draft",
    "--base",
    base,
    "--head",
    branch,
    "--title",
    `(docs): ${project} project context`,
    "--body",
    body,
  ]);
  return { issue, pr: pr.split("\n").pop() ?? pr, files };
}
