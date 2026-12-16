// GitHub sign-in for the Wizard: the lead and threads open issues and pull requests with the GitHub CLI, so the Agents view shows whether
// `gh` is installed and signed in, and "Sign in to GitHub" runs `gh auth login --web` in a console window you can type in.
// The lead gets the same state as one line, so it asks the user to sign in before it plans issue or pull request work.
import { execFile, spawn } from "node:child_process";
import type { Hub } from "./hub.ts";
import { terminalCommand } from "./signin.ts";

export interface GitHubStatus {
  installed: boolean;
  signedIn: boolean;
  account?: string;
  error?: string;
}

export type Run = (args: string[]) => Promise<{ code: number | "missing"; out: string }>;
export type Open = (command: string, args: string[]) => Promise<void>;

const HOST = ["--hostname", "github.com"];
export const LOGIN = ["auth", "login", "--web", ...HOST, "--git-protocol", "https"];

const runGh: Run = (args) =>
  new Promise((done) => {
    execFile("gh", args, { timeout: 15_000, windowsHide: true }, (err, stdout, stderr) => {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      done({ code: code === "ENOENT" ? "missing" : err ? 1 : 0, out: `${stdout}${stderr}` });
    });
  });

export const openConsole: Open = (command, args) =>
  new Promise((done) => {
    spawn(command, args, { stdio: "ignore", windowsVerbatimArguments: true })
      .on("exit", () => done())
      .on("error", () => done());
  });

export async function githubStatus(run: Run = runGh): Promise<GitHubStatus> {
  const { code, out } = await run(["auth", "status", ...HOST]);
  if (code === "missing") return { installed: false, signedIn: false };
  const account = /account (\S+)/.exec(out)?.[1] ?? /Logged in to github\.com as (\S+)/.exec(out)?.[1];
  if (code === 0) return { installed: true, signedIn: true, ...(account ? { account } : {}) };
  const problem = out
    .split("\n")
    .map((l) => l.trim())
    .find((l) => /invalid|expired|failed/i.test(l));
  return { installed: true, signedIn: false, ...(problem ? { error: problem.replace(/^[X✗-]\s*/, "") } : {}) };
}

export function githubLine(status: GitHubStatus): string {
  if (status.signedIn) return `GitHub: signed in${status.account ? ` as ${status.account}` : ""}. You and threads can open issues and pull requests.`;
  const ask = "Before you plan issue or pull request work, ask the user to click Sign in to GitHub in the setup bar at the top of the Wizard.";
  return status.installed ? `GitHub: not signed in. ${ask}` : `GitHub: the GitHub CLI (gh) is not installed. ${ask}`;
}

export function registerGitHub(hub: Hub, run: Run = runGh, open: Open = openConsole): void {
  const send = async (reply: (e: { type: string; data: unknown }) => void) => reply({ type: "github", data: await githubStatus(run) });
  hub.on("github.get", (_e, reply) => void send(reply));
  hub.on("github.signin", () => {
    const method = { id: "github", name: "Sign in to GitHub", description: "", terminal: true, args: LOGIN, env: {} };
    const [command, args] = terminalCommand({ command: "gh", args: [], env: {}, local: false }, method);
    void open(command, args).then(() => send((e) => hub.broadcast(e)));
  });
}
