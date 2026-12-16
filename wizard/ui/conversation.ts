// How one conversation folds its events: a lead chat or a thread gets agent updates, permission cards, plans, usage, checks,
// review files and Verify results. state.ts calls conversation() for every lead.* and thread event.
import type { PermissionOption, SessionUpdate } from "@agentclientprotocol/sdk";
import type { ConversationView, Usage, FileChange, Finding, Item, Checks, Proposal, State, ThreadState } from "./types.ts";
import { action, why, type Verdict } from "./approve.ts";
import { budgetText } from "./blocked.ts";
import { contentText, say } from "./text.ts";

export type Data = Record<string, unknown>;
type Pool = "leads" | "threads";

function blank(id: string): ConversationView {
  return { id, title: "", branch: "", prompt: "", state: "queued", pending: 0, items: [], plan: [] };
}

export function update(state: State, pool: Pool, id: string, change: (c: ConversationView) => Partial<ConversationView>): State {
  const current = state[pool][id] ?? blank(id);
  return { ...state, [pool]: { ...state[pool], [id]: { ...current, ...change(current) } } };
}

function applyUpdate(c: ConversationView, u: SessionUpdate): Partial<ConversationView> {
  switch (u.sessionUpdate) {
    case "agent_message_chunk":
    case "agent_thought_chunk":
      if (u.content.type !== "text") return {};
      return { items: say(c.items, u.sessionUpdate === "agent_message_chunk" ? "agent" : "thought", u.content.text) };
    case "tool_call": {
      const paths = (u.locations ?? []).map((l) => l.path);
      const tool: Item = {
        kind: "tool",
        id: u.toolCallId,
        title: u.title,
        tool: u.kind ?? undefined,
        status: u.status ?? "pending",
        output: contentText(u.content),
        paths,
      };
      return { items: [...c.items, tool] };
    }
    case "tool_call_update":
      return {
        items: c.items.map((i) =>
          i.kind === "tool" && i.id === u.toolCallId
            ? {
                ...i,
                title: u.title ?? i.title,
                status: u.status ?? i.status,
                output: [i.output, contentText(u.content)].filter(Boolean).join("\n"),
                paths: u.locations ? u.locations.map((l) => l.path) : i.paths,
              }
            : i,
        ),
      };
    case "plan":
      return { plan: u.entries };
    default:
      return {};
  }
}

function permission(data: Data, auto: boolean): Item {
  const toolCall = (data.toolCall ?? {}) as { title?: string; name?: string; kind?: string };
  const verdict = (auto ? data : (data.verdict ?? {})) as Verdict;
  return {
    kind: "permission",
    id: String(data.id ?? data.optionId ?? Math.random()),
    title: toolCall.title ?? toolCall.name ?? "tool call",
    ask: `The agent wants to ${action(toolCall.kind)}`,
    why: why(verdict, toolCall.kind),
    reason: verdict.reason ?? "",
    options: (data.options as PermissionOption[] | undefined) ?? [],
    answer: auto ? String(data.optionId) : undefined,
    auto,
  };
}

function agentOf(data: Data): { agent?: string; local: boolean } {
  return { agent: data.agent === undefined ? undefined : String(data.agent), local: data.local === true };
}

export function addTurn(usage: Usage | undefined, data: Data): Usage {
  const tokens = (data.tokens as { total?: number } | undefined)?.total ?? 0;
  const before = usage ?? { seconds: 0, tokens: 0, turns: 0 };
  return { ...before, seconds: before.seconds + Number(data.seconds ?? 0), tokens: before.tokens + tokens, turns: before.turns + 1 };
}

function costOf(c: ConversationView, data: Data): Partial<ConversationView> {
  const cost = data.sessionUpdate === "usage_update" ? (data.cost as Usage["cost"] | null | undefined) : undefined;
  return cost ? { usage: { ...(c.usage ?? { seconds: 0, tokens: 0, turns: 0 }), cost: { amount: cost.amount, currency: cost.currency } } } : {};
}

export function conversation(state: State, pool: Pool, id: string, type: string, data: Data): State {
  switch (type) {
    case "session.started":
      return update(state, pool, id, (c) => ({
        branch: String(data.branch),
        prompt: String(data.prompt),
        title: String(data.prompt).split("\n")[0],
        ...agentOf(data),
        budget: data.budget as ConversationView["budget"],
        items: say(c.items, "user", String(data.prompt)),
      }));
    case "thread.queued":
      return update(state, pool, id, () => ({
        branch: String(data.branch),
        prompt: String(data.prompt),
        title: String(data.prompt).split("\n")[0],
        state: "queued",
      }));
    case "session.prompt":
    case "prompt":
      return update(state, pool, id, (c) => ({
        gap: undefined,
        state: pool === "leads" ? "working" : c.state,
        items: say(c.items, "user", String(data.prompt ?? data.text)),
      }));
    case "agent.stop":
      return update(state, pool, id, (c) => ({ quiet: undefined, state: pool === "leads" ? "idle" : c.state }));
    case "agent.update":
      return update(state, pool, id, (c) => ({ ...applyUpdate(c, data as unknown as SessionUpdate), ...costOf(c, data), quiet: undefined }));
    case "agent.usage":
      return update(state, pool, id, (c) => ({ usage: addTurn(c.usage, data) }));
    case "agent.waiting":
      return update(state, pool, id, () => ({ quiet: Number(data.seconds) }));
    case "agent.timeout":
      return update(state, pool, id, (c) => ({
        quiet: undefined,
        items: [
          ...c.items,
          {
            kind: "report",
            text: `No answer from the agent in ${Number(data.seconds ?? Number(data.minutes) * 60) >= 60 ? `${String(data.minutes)} minutes` : `${String(data.seconds)} seconds`}, so the Wizard stopped this turn. A local model may be too slow on this machine.`,
          },
        ],
      }));
    case "permission.request":
      return update(state, pool, id, (c) => ({ pending: c.pending + 1, items: [...c.items, permission(data, false)] }));
    case "permission.auto":
      return update(state, pool, id, (c) => ({ items: [...c.items, permission(data, true)] }));
    case "permission.answer":
      return update(state, pool, id, (c) => ({
        pending: Math.max(0, c.pending - 1),
        items: c.items.map((i) => (i.kind === "permission" && i.id === data.id ? { ...i, answer: String(data.optionId ?? "cancelled") } : i)),
      }));
    case "thread.state":
      return update(state, pool, id, () => ({ state: data.state as ThreadState }));
    case "report":
      if (typeof data.thread !== "string") return update(state, pool, id, (c) => ({ items: [...c.items, { kind: "report", text: String(data.text) }] }));
      return update(state, pool, id, (c) => ({
        items: [
          ...c.items.filter((i) => !(i.kind === "report" && i.thread === data.thread)),
          { kind: "report", text: String(data.text), thread: data.thread as string },
        ],
      }));
    case "review":
      return update(state, pool, id, () => ({
        files: (data.files as FileChange[] | undefined) ?? [],
        proposals: (data.proposals as Proposal[] | undefined) ?? [],
      }));
    case "proposal.decided":
      return update(state, pool, id, (c) => ({ proposals: c.proposals?.map((p) => (p.path === data.path ? { ...p, status: String(data.status) } : p)) }));
    case "checks":
      return update(state, pool, id, () => ({ checks: data as unknown as Checks }));
    case "repair.try":
      return update(state, pool, id, (c) => ({
        gap: undefined,
        items: [
          ...c.items,
          {
            kind: "report",
            text: `Checks failed (${(data.failed as string[]).join(", ")}). The Wizard sent them back to the agent, try ${String(data.try)} of ${String(data.of)}.`,
          },
        ],
      }));
    case "repair.stop":
      return update(state, pool, id, (c) => ({
        gap: String(data.gap),
        items: [...c.items, { kind: "report", text: `The Wizard stopped the repair loop: ${String(data.gap)}` }],
      }));
    case "budget.hit":
      return update(state, pool, id, (c) => ({
        gap: budgetText(data),
        items: [...c.items, { kind: "report", text: `The Wizard paused this thread. ${budgetText(data)}` }],
      }));
    case "budget.added":
      return update(state, pool, id, (c) => ({
        gap: undefined,
        budget: { minutes: Number(data.minutes), tokens: Number(data.tokens) },
        items: [...c.items, { kind: "report", text: `Budget raised to ${String(data.minutes)} agent minutes. Send a follow-up to go on.` }],
      }));
    case "verify.started":
    case "verify.verdict":
      return update(state, pool, id, () => ({
        verdict: {
          commit: String(data.commit),
          verifier: String(data.verifier),
          verdict: data.verdict === undefined ? undefined : String(data.verdict),
          findings: Array.isArray(data.findings) ? (data.findings as Finding[]) : undefined,
        },
      }));
    case "proof.checked":
      return update(state, pool, id, () => ({ proof: data as unknown as ConversationView["proof"] }));
    case "verify.screenshots":
      return update(state, pool, id, () => ({ shots: data as unknown as ConversationView["shots"] }));
    case "pr.opened":
      return update(state, pool, id, () => ({ prUrl: String(data.url) }));
    case "started":
      return update(state, pool, id, () => ({ title: String(data.project), state: "idle", ...agentOf(data) }));
    case "closed":
    case "session.closed":
      return update(state, pool, id, (c) => ({ pending: 0, state: c.state === "done" ? "done" : "stopped" }));
    default:
      return state;
  }
}
