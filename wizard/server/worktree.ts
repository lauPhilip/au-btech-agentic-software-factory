// Thread plumbing for the Wizard: each thread gets its own git worktree and branch, its agent runs as a child process over ACP,
// and the text the agent says is pulled out of its updates for the transcript the lead reads (its last TRANSCRIPT characters).
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { spawnAgent, stopAgent, type AgentCommand, type Target } from "./runner.ts";

export type Connect = (agent: AgentCommand, cwd: string) => { target: Target; stop?: () => void };

export const TRANSCRIPT = 4000;

export function said(type: string, data: unknown): string {
  const update = data as { sessionUpdate?: string; content?: { type?: string; text?: string } } | undefined;
  if (type === "agent.update" && update?.sessionUpdate === "agent_message_chunk" && update.content?.type === "text") return update.content.text ?? "";
  return type === "agent.stop" ? "\n\n" : "";
}

export function branchName(prefix: string, prompt: string, id: string): string {
  const words = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 5)
    .join("-");
  return `${prefix}${words || "session"}-${id.slice(0, 6)}`;
}

export function addWorktree(repo: string, dir: string, branch: string): string {
  const path = join(repo, dir, branch.replaceAll("/", "-"));
  execFileSync("git", ["-C", repo, "worktree", "add", "-b", branch, path, "HEAD"], { stdio: "pipe" });
  return path;
}

export const spawnConnect: Connect = (agent, cwd) => {
  const { target, child } = spawnAgent(agent, cwd);
  return { target, stop: () => stopAgent(child) };
};
