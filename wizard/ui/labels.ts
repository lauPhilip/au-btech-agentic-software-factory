// Labels the Wizard UI shows for agents, GitHub sign-in, threads and their usage, and why the lead can't start yet.
// Pure functions of the state; state.ts re-exports them for the views.
import type { AgentStatusView, GitHubView, LocalModelsView, State, ThreadState, Usage } from "./types.ts";

export function agentLabel(c: { agent?: string; local?: boolean }): string {
  return c.agent ? `${c.agent}${c.local ? " (local model)" : ""}` : "";
}

export function signInText(a: AgentStatusView, models?: LocalModelsView): string {
  if (a.error) return `Could not start: ${a.error}`;
  if (a.state === "checking") return "Checking…";
  if (a.local) return models?.ollama || models?.lmstudio ? "Model server is running." : "No model server found. Install Ollama from ollama.com.";
  if (a.state === "authenticated") return a.accounts.length > 0 ? `Signed in as ${a.accounts.join(", ")}.` : "Signed in.";
  if (a.state === "not_required") return "Ready, no sign-in needed.";
  return a.state === "unauthenticated" ? "Not signed in." : "Sign-in status unknown.";
}

export function githubText(g?: GitHubView): string {
  if (!g) return "Checking…";
  if (!g.installed) return "GitHub CLI not found. Install it from cli.github.com, then press Check again.";
  if (g.signedIn) return `Signed in as ${g.account ?? "your GitHub account"}.`;
  return `Not signed in${g.error ? ` (${g.error})` : ""}. The lead and threads need this to open issues and pull requests.`;
}

export function agentReady(a: AgentStatusView, models?: LocalModelsView): boolean {
  if (a.error || a.state === "checking") return false;
  return a.local ? !!(models?.ollama || models?.lmstudio) : a.state !== "unauthenticated";
}

function agentState(a: AgentStatusView, models?: LocalModelsView): string {
  if (a.state === "checking") return "checking";
  if (a.error) return "can't start";
  if (a.local) return agentReady(a, models) ? "ready" : "no model server";
  if (a.state === "authenticated") return "signed in";
  if (a.state === "not_required") return "ready";
  return a.state === "unauthenticated" ? "not signed in" : "status unknown";
}

export function agentOption(a: AgentStatusView, models?: LocalModelsView): string {
  return `${a.name}${a.default ? " (default)" : ""} · ${agentState(a, models)}`;
}

export function leadBlocker(state: State, project?: string): string | undefined {
  const name = state.projects.find((p) => p.name === project)?.agent ?? state.agents?.find((a) => a.default)?.name;
  const a = state.agents?.find((x) => x.name === name);
  if (!a || a.state === "checking" || agentReady(a, state.models)) return undefined;
  return `Set up ${a.name} on the Project page first.`;
}

export function usageLabel(u: Usage | undefined): string {
  if (!u || u.turns === 0) return "";
  const tokens = u.tokens >= 1000 ? `${Math.round(u.tokens / 1000)}k tokens` : u.tokens > 0 ? `${u.tokens} tokens` : "";
  const time = u.seconds >= 60 ? `${Math.round(u.seconds / 60)} min` : `${Math.round(u.seconds)} s`;
  const money = u.cost ? `${u.cost.amount.toFixed(2)} ${u.cost.currency}` : "";
  return [tokens, time, money].filter(Boolean).join(", ");
}

export function stateLabel(c: { state: ThreadState; quiet?: number }): string {
  const quiet = c.quiet && c.state === "working" ? `, no reply for ${c.quiet >= 60 ? `${Math.round(c.quiet / 60)} min` : `${c.quiet} s`}` : "";
  return `${LABELS[c.state]}${quiet}`;
}

export const LABELS: Record<ThreadState, string> = {
  queued: "queued",
  working: "working",
  waiting: "waiting for you",
  review: "review ready",
  blocked: "blocked",
  idle: "idle",
  done: "done",
  stopped: "stopped",
};
