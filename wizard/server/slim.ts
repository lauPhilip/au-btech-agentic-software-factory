// Slim session options for small local models (specs/local-slim/proposal.md). Claude Code's own prompt, a dozen built-in tools and thinking
// come to ~14k tokens, and it hides MCP tools behind ToolSearch, so a 4B model never sees the Wizard's thread tools and calls Write instead.
// In slim mode claude-agent-acp gets our system prompt as the whole prompt (a string replaces its preset), a short tool list and no thinking.
// The lead gets no built-in tools, so its thread tools load directly; the station tools are left out, since Classify and Grill need a stronger
// model. A thread gets the six tools it needs to read, change and test code, plus the connectors it was given.
export type Slim = "lead" | "thread";

export const LEAD_LINE = "To get work done, call mcp__wizard__start_thread with a short title and the full task. Never write files yourself.";

export const THREAD_PROMPT = [
  "You are a coding agent in a git worktree of this repo. Do the task in the first message and nothing else.",
  "Read AGENTS.md and the files you change first. Keep the change small. Run the tests the task or AGENTS.md names.",
  "When it works, commit with git. Then say in two or three short sentences what you changed and how you tested it.",
].join(" ");

export const THREAD_TOOLS = ["Read", "Write", "Edit", "Bash", "Glob", "Grep"];

export const STATION_TOOLS = ["mcp__wizard__list_new_issues", "mcp__wizard__classify_issue", "mcp__wizard__grill_issue"];

export function slimMeta(kind: Slim, rule: string, append: string): { systemPrompt: string; options: Record<string, unknown> } {
  const text = kind === "lead" ? [rule, LEAD_LINE, append] : [THREAD_PROMPT, rule, append];
  const tools = kind === "lead" ? { tools: [], disallowedTools: STATION_TOOLS } : { tools: THREAD_TOOLS };
  return { systemPrompt: text.filter(Boolean).join("\n\n"), options: { ...tools, thinking: { type: "disabled" } } };
}
