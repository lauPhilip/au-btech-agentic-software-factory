// Tests for the Wizard desktop: which page opens first, keys and taskbar moves between pages, the first-run steps and Today list, and how the UI folds projects, the lead chat, approval cards and threads into one state.
import type { State } from "../wizard/ui/types.ts";
import type { DeskEvent } from "../wizard/server/hub.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { initial } from "../wizard/ui/state.ts";
import { steps, todayThreads } from "../wizard/ui/welcome.ts";
import { logText } from "../wizard/ui/settings.ts";
import { close, focusAfter, go, gridMove, iconOrder, move, moveIn, pageKey, startNav } from "../wizard/ui/desktop.ts";
import { arrowMove, waitOn } from "../wizard/ui/taskbar.ts";

test("the first-run steps tick from the app's own state, and Today lists open threads, waiting ones first", () => {
  assert.deepEqual(
    steps(initial).map((s) => s.done),
    [false, false, false, false],
  );
  assert.deepEqual(
    steps(initial).map((s) => s.page),
    ["project", "settings", undefined, "workbench"],
  );
  const ready = {
    ...initial,
    setup: [{ name: "git", ok: true, fix: "" }],
    agents: [{ name: "claude", local: false, state: "authenticated", accounts: [], methods: [] }],
    projects: [{ name: "invoices", description: "d", repos: [], threads: { approval: "ask" as const, workspace: "local" as const } }],
    project: "invoices",
  };
  assert.deepEqual(
    steps(ready).map((s) => s.done),
    [true, true, false, false],
    "GitHub not signed in yet",
  );
  assert.deepEqual(
    steps({ ...ready, github: { installed: true, signedIn: true } }).map((s) => s.done),
    [true, true, true, false],
  );
  const unknown = { ...ready, agents: [{ ...ready.agents[0], state: "unknown" }] };
  assert.equal(steps(unknown)[1].done, false, "an unknown sign-in is not done");
  const thread = (id: string, state: string, pending: number) => ({ id, state, pending });
  const threads = { a: thread("a", "working", 0), b: thread("b", "done", 0), c: thread("c", "waiting", 1), d: thread("d", "stopped", 0) };
  assert.match(logText({ mode: "research", participant: "p7" }), /participant p7/);
  assert.match(logText(undefined), /^Off\./);
  assert.deepEqual(
    todayThreads({ ...initial, threads } as unknown as State).map((t) => t.id),
    ["c", "a"],
  );
});

test("the Wizard opens on the hash page, else the last page used, else the Desktop, keys move between pages and taskbar buttons move", () => {
  assert.deepEqual(startNav("", null), { current: "desktop", open: [] });
  assert.deepEqual(startNav("", "not json"), { current: "desktop", open: [] });
  assert.deepEqual(startNav("", JSON.stringify({ current: "workbench", open: [] })), { current: "workbench", open: ["workbench"] });
  assert.deepEqual(startNav("", JSON.stringify({ current: "gone", open: ["gone", "workbench"] })), { current: "desktop", open: ["workbench"] });
  assert.deepEqual(startNav("#workbench", JSON.stringify({ current: "desktop", open: [] })), { current: "workbench", open: ["workbench"] });
  const nav = go({ current: "desktop", open: [] }, "workbench");
  assert.deepEqual(nav, { current: "workbench", open: ["workbench"] });
  assert.deepEqual(go(nav, "workbench"), nav);
  assert.deepEqual(go(nav, "nope"), { current: "desktop", open: ["workbench"] });
  assert.deepEqual(close(nav, "workbench"), { current: "desktop", open: [] });
  const three = { current: "project", open: ["workbench", "project", "numbers"] };
  assert.deepEqual(move(three, "numbers", 0).open, ["numbers", "workbench", "project"]);
  assert.deepEqual(move(three, "workbench", 2).open, ["project", "numbers", "workbench"]);
  assert.deepEqual(move(three, "workbench", -1).open, three.open);
  assert.deepEqual(move(three, "project", 9).open, ["workbench", "numbers", "project"]);
  assert.equal(move(three, "desktop", 0), three);
  assert.equal(move(three, "numbers", 0).current, "project");
  assert.equal(arrowMove("ArrowLeft", true, 1), 0);
  assert.equal(arrowMove("ArrowRight", true, 1), 2);
  assert.equal(arrowMove("ArrowLeft", false, 1), undefined);
  assert.equal(arrowMove("a", true, 1), undefined);
  assert.equal(waitOn(three), "workbench");
  assert.equal(waitOn(close(three, "workbench")), "desktop");
  assert.equal(pageKey("1", true, true), "workbench");
  assert.equal(pageKey("2", true, false), "project");
  assert.equal(pageKey("9", true, false), "help");
  assert.equal(pageKey("Escape", false, false), "desktop");
  assert.equal(pageKey("Escape", false, true), undefined);
  assert.equal(pageKey("1", false, false), undefined);
  assert.equal(pageKey("1", true, false, ["help", "workbench"]), "help");
  const all = iconOrder(null);
  assert.equal(all[0], "workbench");
  assert.deepEqual(iconOrder(JSON.stringify(["help", "gone", "help", "rules"])).slice(0, 3), ["help", "rules", "workbench"]);
  assert.equal(iconOrder(JSON.stringify(["help"])).length, all.length);
  assert.deepEqual(iconOrder("not json"), all);
  assert.deepEqual(moveIn(["a", "b", "c"], "c", 0), ["c", "a", "b"]);
  assert.deepEqual(moveIn(["a", "b"], "x", 0), ["a", "b"]);
  assert.equal(gridMove(0, 8, 3, "ArrowRight"), 1);
  assert.equal(gridMove(1, 8, 3, "ArrowDown"), 4);
  assert.equal(gridMove(1, 8, 3, "ArrowUp"), 0);
  assert.equal(gridMove(6, 8, 3, "ArrowDown"), 7);
  assert.equal(gridMove(5, 8, 3, "End"), 7);
  assert.equal(gridMove(5, 8, 3, "a"), 5);
  assert.equal(focusAfter("settings", "desktop"), '.home__icon[data-page="settings"]');
  assert.equal(focusAfter("desktop", "settings"), "main h2");
  assert.equal(focusAfter("desktop", "desktop"), undefined);
});

test("the Wizard UI folds projects, the lead chat, approval cards and thread states into one state", async () => {
  const { agentLabel, agentReady, reduce, initial, signInText, stateLabel, Store } = await import("../wizard/ui/state.ts");
  const events: DeskEvent[] = [
    {
      type: "hello",
      data: { repo: "/r", projects: [{ name: "factory", description: "d", repos: [], threads: { approval: "ask", workspace: "local" } }], sessions: [] },
    },
    { type: "lead.started", session: "lead-1", data: { project: "factory", agent: "claude", local: false } },
    { type: "lead.prompt", session: "lead-1", data: { text: "Plan the installer" } },
    { type: "lead.agent.update", session: "lead-1", data: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "On it" } } },
    { type: "thread.approval", session: "factory", data: { id: "a1", title: "Add installer", task: "t" } },
    { type: "thread.approved", data: { id: "a1", ok: true } },
    { type: "session.started", session: "t1", data: { branch: "wizard/add-installer-1", prompt: "Add installer\n\nt", agent: "local", local: true } },
    { type: "thread.state", session: "t1", data: { state: "working" } },
    { type: "lead.report", session: "lead-1", data: { text: "Thread t1 is now review." } },
    { type: "lead.agent.stop", session: "lead-1", data: "end_turn" },
  ];
  const state = events.reduce(reduce, initial);
  assert.equal(state.project, "factory");
  assert.equal(state.lead, "lead-1");
  const lead = state.leads["lead-1"];
  assert.deepEqual(
    lead.items.map((i) => i.kind),
    ["message", "message", "approval", "report"],
  );
  assert.equal(lead.state, "idle");
  assert.deepEqual(state.approvals, [{ id: "a1", project: "factory", title: "Add installer", task: "t", answer: true }]);
  assert.equal(state.threads.t1.title, "Add installer");
  assert.equal(state.threads.t1.state, "working");
  assert.deepEqual([agentLabel(lead), agentLabel(state.threads.t1)], ["claude", "local (local model)"]);
  const quiet = [
    { type: "agent.waiting", session: "t1", data: { seconds: 180 } },
    { type: "agent.timeout", session: "t1", data: { minutes: 10 } },
  ];
  assert.equal(stateLabel(reduce(state, quiet[0]).threads.t1), "working, no reply for 3 min");
  assert.equal(stateLabel(reduce(state, { ...quiet[0], data: { seconds: 3 } }).threads.t1), "working, no reply for 3 s");
  const claude = { name: "claude", local: false, state: "authenticated", accounts: ["a@b.dk"], methods: [] };
  const agents = [
    { type: "agents.signin", data: { name: "claude" } },
    { type: "agents", data: [claude] },
    { type: "models", data: { ollama: false, lmstudio: false, models: [] } },
  ].reduce(reduce, state);
  assert.deepEqual([reduce(state, { type: "agents.signin", data: { name: "claude" } }).signingIn, agents.signingIn], ["claude", undefined]);
  assert.equal(signInText(claude), "Signed in as a@b.dk.");
  assert.deepEqual(
    [agentReady(claude), agentReady({ ...claude, state: "unauthenticated" }), agentReady({ ...claude, local: true }, agents.models)],
    [true, false, false],
  );
  assert.equal(reduce(state, { type: "project.agent", data: { name: "factory", agent: "codex" } }).projects[0].agent, "codex");
  assert.deepEqual(
    [signInText({ ...claude, state: "unauthenticated" }), signInText({ ...claude, local: true }, agents.models)],
    ["Not signed in.", "No model server found. Install Ollama from ollama.com."],
  );
  const stopped = quiet.reduce(reduce, state).threads.t1;
  assert.deepEqual([stopped.quiet, stopped.items.at(-1)?.kind], [undefined, "report"]);

  const sent: DeskEvent[] = [];
  let listener: (e: DeskEvent) => void = () => undefined;
  const store = new Store({ send: (e) => void sent.push(e), onEvent: (l) => (listener = l) });
  let renders = 0;
  store.subscribe(() => renders++);
  listener({ type: "hello", data: { repo: "/r" } });
  store.send({ type: "select", session: "t1" });
  store.send({ type: "lead.prompt", session: "lead-1", data: { text: "hi" } });
  assert.equal(store.state.selected, "t1");
  assert.deepEqual(
    sent.map((e) => e.type),
    ["lead.prompt"],
  );
  assert.equal(renders, 2);
});
