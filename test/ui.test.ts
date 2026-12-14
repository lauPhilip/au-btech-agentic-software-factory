// Tests for the Wizard's plain-language UI text: approval cards say what the agent wants to do and why it needs a person, from the zone gate's verdict,
// and the line a screen reader hears when something waits.
// Also: the retro window buttons (minimize, maximize toggles, close), closing an open thread, the retro scrollbars and two-column Workbench in the built styles, blocked reasons, what waits for a person, zoom keys, tab keys, the overview, first-run steps, the About window, the log label, the header's error text and the Terminal tab's commands.
// And: the brand icon sprite, and the Desktop's pages: where the Wizard opens, opening, closing and moving pages, the Desktop icon order, page keys and arrow keys between icons,
// where focus goes when a page opens or closes, and Tab wrapping inside the About window. And when the Update button shows, and what About says about updates.
import { nothing } from "lit";
import type { State } from "../wizard/ui/types.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { action, allowed, modeOf, why } from "../wizard/ui/approve.ts";
import { announce, shouldNotify, waiting } from "../wizard/ui/attention.ts";
import { blockedReason } from "../wizard/ui/blocked.ts";
import { bombFor } from "../wizard/ui/bomb.ts";
import { initial, reduce } from "../wizard/ui/state.ts";
import { noteForm } from "../wizard/ui/notes.ts";
import { keyParts } from "../wizard/ui/docblock.ts";
import { zoomStep } from "../wizard/zoom.ts";
import { HEADER_HEIGHT, windowAction } from "../wizard/frame.ts";
import { external } from "../wizard/links.ts";
import { GUIDE, welcomeHtml } from "../wizard/welcome-page.ts";
import { about, wrapTab } from "../wizard/ui/about.ts";
import { steps, todayThreads } from "../wizard/ui/welcome.ts";
import { logText } from "../wizard/ui/settings.ts";
import { nextTab } from "../wizard/ui/tabs.ts";
import { explain, projectPicker } from "../wizard/ui/header.ts";
import { terminalText } from "../wizard/ui/commands.ts";
import { compile } from "sass";
import { readFileSync } from "node:fs";
import { close, focusAfter, go, gridMove, iconOrder, move, moveIn, pageKey, startNav } from "../wizard/ui/desktop.ts";
import { arrowMove, waitOn } from "../wizard/ui/taskbar.ts";
import { aboutText, notice } from "../wizard/ui/update.ts";

test("approval cards explain the gate's verdict in plain words", () => {
  assert.equal(action("execute"), "run a command");
  assert.equal(action(undefined), "use a tool");
  assert.equal(why({ rule: "autonomy", reason: "execute needs a person, zone tooling is manual", zone: "tooling", mode: "manual" }, "execute"),
    "The tooling zone is manual. Agents there ask before they run a command.");
  assert.equal(why({ rule: "autonomy", reason: "edit needs a person, zone governance is manual", zone: "governance", mode: "manual" }, "edit"), "The governance zone is manual. Agents there ask before they change files.");
  assert.equal(why({ rule: "autonomy", reason: "git push is a sensitive command" }, "execute"), "git push is on the sensitive commands list, so it always needs a person.");
  assert.equal(why({ rule: "autonomy", reason: "path outside the worktree" }, "edit"), "It touches files outside this thread's own folder.");
  assert.equal(why({ rule: "permissions", reason: "irreversible connector tool" }, "other"), "This connector action cannot be undone.");
  assert.equal(why({ rule: "lead", reason: "tool kind other asks for the lead" }, "other"), "The lead needs your OK for this.");
  assert.equal(why({ rule: "x", reason: "something new" }, "read"), "something new");
});

test("a permission request becomes a card with the plain ask and the rule detail", () => {
  const state = reduce(initial, { type: "permission.request", session: "s", data: {
    id: "p", verdict: { verdict: "ask", rule: "autonomy", reason: "edit needs a person, zone governance is manual", zone: "governance", mode: "manual" },
    toolCall: { toolCallId: "t", title: "Edit rules/code.md", kind: "edit" }, options: [],
  } });
  const card = state.threads.s.items.find((i) => i.kind === "permission");
  assert.ok(card && card.kind === "permission");
  assert.equal(card.ask, "The agent wants to change files");
  assert.match(card.why, /governance zone is manual/);
  assert.equal(card.reason, "edit needs a person, zone governance is manual");
});

test("a blocked thread says why in one line", () => {
  const output = "Error: Cannot find module 'tsx'\n  code: 'MODULE_NOT_FOUND'";
  assert.equal(blockedReason({ state: "idle" }), undefined);
  assert.equal(blockedReason({ state: "blocked", checks: { ok: false, output, results: [] } }), "Checks could not run: the repo needs npm ci once.");
  assert.equal(blockedReason({ state: "blocked", checks: { ok: false, results: [{ name: "commits", ok: false, details: [] }, { name: "files", ok: true, details: [] }] } }),
    "Checks fail: commits. See Diff and checks.");
  assert.equal(blockedReason({ state: "blocked", error: "agent crashed\nstack" }), "agent crashed");
  const state = reduce(reduce(initial, { type: "session.started", session: "t", data: { prompt: "p" } }), { type: "error", session: "t", data: "agent crashed" });
  assert.equal(state.threads.t.error, "agent crashed");
  assert.equal(state.error, undefined);
});

test("a thread that stopped for good gets the bomb box once, a budget pause or a plain block does not", () => {
  const thread = (data: Record<string, unknown>) => ({ threads: { t: { id: "t", title: "Fix dates", branch: "b", prompt: "", state: "blocked", pending: 0, items: [], plan: [], ...data } } }) as never;
  assert.deepEqual(bombFor(thread({ gap: "The last fix changed nothing." }), new Set()), { id: "t", title: "Fix dates", reason: "Needs a person: The last fix changed nothing.", key: "t:Needs a person: The last fix changed nothing." });
  assert.equal(bombFor(thread({ error: "agent crashed" }), new Set())?.reason, "agent crashed");
  assert.equal(bombFor(thread({ error: "agent crashed" }), new Set(["t:agent crashed"])), undefined);
  assert.equal(bombFor(thread({ gap: "Budget used: 60 of 60 agent minutes." }), new Set()), undefined);
  assert.equal(bombFor(thread({}), new Set()), undefined);
  assert.equal(bombFor(thread({ error: "agent crashed" }), new Set(), "t"), undefined);
  assert.equal(bombFor(thread({ state: "working", error: "x" }), new Set()), undefined);
  const css = compile("wizard/ui/wizard.scss").css;
  assert.match(css, /\.bomb \{[^}]*animation: fds-shake 0\.3s steps\(6\)/);
  assert.match(css, /\.bomb__spark \{[^}]*animation: fds-blink 0\.5s steps\(1\) infinite/);
});

test("the header counts what waits for a person and notifies only in the background", () => {
  assert.deepEqual(waiting(initial), { count: 0, thread: undefined, text: "" });
  const asked = reduce(reduce(initial, { type: "session.started", session: "t", data: { prompt: "Fix dates" } }), {
    type: "permission.request", session: "t", data: { id: "p", verdict: { verdict: "ask" }, toolCall: { toolCallId: "x", title: "Run", kind: "execute" }, options: [] },
  });
  const cards = { ...asked, approvals: [{ id: "a", project: "factory", title: "New", task: "Do it" }] };
  assert.deepEqual(waiting(cards), { count: 2, thread: "t", text: "Fix dates needs your OK" });
  assert.equal(announce(waiting(cards)), "Waiting for you: Fix dates needs your OK");
  assert.equal(announce(waiting({ ...initial, approvals: cards.approvals })), "Waiting for you: Start a thread? New");
  assert.equal(announce(waiting(initial)), "");
  assert.equal(shouldNotify(0, 1, false), true);
  assert.equal(shouldNotify(0, 1, true), false);
  assert.equal(shouldNotify(1, 1, false), false);
});

test("Ctrl or Cmd with + - 0 zooms the window, other keys do nothing, and the window buttons minimize, toggle maximize and close", () => {
  const key = (k: string, control = true, type = "keyDown") => zoomStep({ type, key: k, control, meta: false });
  assert.deepEqual([key("="), key("+"), key("-"), key("0")], [0.5, 0.5, -0.5, 0]);
  assert.deepEqual([key("a"), key("=", false), key("=", true, "keyUp")], [undefined, undefined, undefined]);
  assert.match(compile("wizard/ui/wizard.scss").css, new RegExp(`\\.appbar \\{[^}]*height: ${HEADER_HEIGHT}px`));
  const calls: string[] = [];
  let max = false;
  const win = { minimize: () => calls.push("min"), maximize: () => (max = true), unmaximize: () => (max = false), isMaximized: () => max, close: () => calls.push("close") };
  const handled = ["window.minimize", "window.maximize", "window.exit", "select", undefined].map((t) => windowAction(win, t));
  assert.deepEqual([handled, calls, max], [[true, true, true, false, false], ["min", "close"], true]);
  windowAction(win, "window.maximize");
  assert.equal(max, false);
});

test("the About window shows the version and where it was made, only https links leave the app, and the Welcome page has no script", () => {
  const info = about();
  assert.match(info.version, /^\d+\.\d+\.\d+/);
  assert.equal(info.licence, "Apache-2.0");
  assert.equal(info.made, "Department of Business Development and Technology, Aarhus University");
  assert.deepEqual(info.links.map((link) => link.label), ["Read the docs", "Report a bug", "What changed"]);
  assert.ok(info.links.every((link) => external(link.href)));
  assert.equal(external("file:///etc/passwd"), false);
  assert.equal(external("http://example.com"), false);
  assert.equal(external("not a url"), false);
  const page = welcomeHtml("data:,", "<b>no</b>");
  assert.ok(external(GUIDE) && page.includes('href="welcome:open"') && page.includes('href="welcome:quit"') && !page.includes("<script"));
  assert.match(page, /role="alert">&lt;b&gt;no&lt;\/b&gt;</);
  assert.doesNotMatch(welcomeHtml("data:,"), /role="alert"/);
  assert.equal(wrapTab(3, 4, false), 0);
  assert.equal(wrapTab(-1, 4, false), 0);
  assert.equal(wrapTab(1, 4, false), undefined);
  assert.equal(wrapTab(0, 4, true), 3);
  assert.equal(wrapTab(2, 4, true), undefined);
  assert.equal(wrapTab(0, 0, false), undefined);
});

test("the first-run steps tick from the app's own state, and Today lists open threads, waiting ones first", () => {
  assert.deepEqual(steps(initial).map((s) => s.done), [false, false, false, false]);
  assert.deepEqual(steps(initial).map((s) => s.page), ["project", "project", undefined, "workbench"]);
  const ready = {
    ...initial,
    setup: [{ name: "git", ok: true, fix: "" }],
    agents: [{ name: "claude", local: false, state: "authenticated", accounts: [], methods: [] }],
    projects: [{ name: "invoices", description: "d", repos: [], threads: { approval: "ask" as const, workspace: "local" as const } }],
    project: "invoices",
  };
  assert.deepEqual(steps(ready).map((s) => s.done), [true, true, false, false], "GitHub not signed in yet");
  assert.deepEqual(steps({ ...ready, github: { installed: true, signedIn: true } }).map((s) => s.done), [true, true, true, false]);
  const unknown = { ...ready, agents: [{ ...ready.agents[0], state: "unknown" }] };
  assert.equal(steps(unknown)[1].done, false, "an unknown sign-in is not done");
  const thread = (id: string, state: string, pending: number) => ({ id, state, pending });
  const threads = { a: thread("a", "working", 0), b: thread("b", "done", 0), c: thread("c", "waiting", 1), d: thread("d", "stopped", 0) };
  assert.match(logText({ mode: "research", participant: "p7" }), /participant p7/);
  assert.match(logText(undefined), /^Off\./);
  assert.deepEqual(todayThreads({ ...initial, threads } as unknown as State).map((t) => t.id), ["c", "a"]);
});

test("arrow keys, Home and End move along a tab row and wrap around", () => {
  assert.deepEqual([nextTab(0, 4, "ArrowRight"), nextTab(3, 4, "ArrowRight"), nextTab(0, 4, "ArrowLeft"), nextTab(2, 4, "Home"), nextTab(1, 4, "End")], [1, 0, 3, 0, 3]);
  assert.equal(nextTab(1, 4, "a"), undefined);
});

test("the Rules tab says what agents may do in each mode, and a zone with no mode is manual", () => {
  assert.deepEqual([allowed("manual"), allowed("auto"), allowed("closed")], ["read; ask before each edit or command", "read, edit and run commands; ask on sensitive things", "nothing; they never see these files"]);
  assert.deepEqual([modeOf({}), modeOf({ mode: "auto" }), modeOf({ mode: "auto", closed: true })], ["manual", "auto", "closed"]);
});

test("Settings has Add note unless the log is off, keys split into key caps, and a saved note shows on its thread", () => {
  assert.equal(noteForm({ ...initial, log: undefined }, () => {}), nothing);
  assert.equal(noteForm({ ...initial, log: { mode: "off" } }, () => {}), nothing);
  assert.notEqual(noteForm({ ...initial, log: { mode: "local" } }, () => {}), nothing);
  assert.deepEqual(keyParts("Ctrl+1 to Ctrl+9"), [["Ctrl", "1"], "to", ["Ctrl", "9"]]);
  assert.deepEqual(keyParts("Ctrl+= and Ctrl+0"), [["Ctrl", "="], "and", ["Ctrl", "0"]]);
  assert.deepEqual(keyParts("Escape"), [["Escape"]]);
  const state = reduce(reduce(initial, { type: "session.started", session: "t", data: { prompt: "p" } }), { type: "note.added", session: "t", data: { text: "we argued" } });
  assert.equal(state.notes, 1);
  assert.deepEqual(state.threads.t.items.at(-1), { kind: "report", text: "Your note: we argued" });
});

test("a thread shows that verifying started, then the verdict with its commit and findings", () => {
  let state = reduce(initial, { type: "verify.started", session: "s", data: { commit: "abc1234def", verifier: "v" } });
  assert.deepEqual(state.threads.s.verdict, { commit: "abc1234def", verifier: "v", verdict: undefined, findings: undefined });
  const finding = { severity: "major", category: "bug", file: "a.ts", line: 3, message: "Off by one" };
  state = reduce(state, { type: "verify.verdict", session: "s", data: { commit: "abc1234def", verifier: "v", verdict: "not verified", findings: [finding] } });
  assert.equal(state.threads.s.verdict?.verdict, "not verified");
  assert.deepEqual(state.threads.s.verdict?.findings, [finding]);
});

test("a repair try and a repair stop show in the transcript, and the gap says why the thread is blocked", () => {
  let state = reduce(initial, { type: "repair.try", session: "s", data: { try: 1, of: 3, commit: "c", failed: ["tests"] } });
  assert.match(JSON.stringify(state.threads.s.items.at(-1)), /Checks failed \(tests\)\. The Wizard sent them back to the agent, try 1 of 3\./);
  state = reduce(state, { type: "repair.stop", session: "s", data: { reason: "budget", gap: "tests still fails after 3 tries.", tries: 3, commit: "c", failed: ["tests"] } });
  state = reduce(state, { type: "thread.state", session: "s", data: { state: "blocked" } });
  assert.equal(blockedReason(state.threads.s), "Needs a person: tests still fails after 3 tries.");
  state = reduce(state, { type: "session.prompt", session: "s", data: { prompt: "try another way" } });
  assert.equal(state.threads.s.gap, undefined);
  const couldNot = { state: "blocked" as const, checks: { ok: false, output: "Error: Cannot find module tsx", results: [{ name: "lint", ok: true, details: [] }] } };
  assert.equal(blockedReason(couldNot), "Checks could not run: the repo needs npm ci once.");
});

test("an open thread can be closed again, and the styles have retro scrollbars, a two-column Workbench, wrapping composer buttons, no plain font, and 20px chat icons with readable line length", () => {
  const open = reduce(reduce(initial, { type: "session.started", session: "t", data: { prompt: "p" } }), { type: "select", session: "t" });
  assert.equal(open.selected, "t");
  assert.equal(reduce(open, { type: "select", session: undefined }).selected, undefined);
  const css = compile("wizard/ui/wizard.scss").css;
  assert.match(css, /::-webkit-scrollbar \{\s*width: 16px;/);
  assert.match(css, /::-webkit-scrollbar-thumb \{[^}]*box-shadow: inset/);
  assert.match(css, /grid-template-areas: "lead threads";/);
  assert.doesNotMatch(css, /wizard-projects|projects--collapsed/);
  assert.doesNotMatch(css, /scrollbar-(color|width)|font-plain/);
  assert.match(css, /\.composer \{\s*display: flex;\s*flex-wrap: wrap;/);
  assert.match(css, /\.avatar \{[^}]*width: 20px;\s*height: 20px;/);
  assert.match(css, /\.entry--chat > \.entry__text, \.entry--chat > \.entry__said \{\s*max-width: 66ch;/);
  assert.match(readFileSync("brand/icons.svg", "utf8"), /<symbol id="fds-person" viewBox="0 0 10 10">/);
});

test("the brand sprite has every icon the brand README lists", () => {
  const sprite = readFileSync(new URL("../brand/icons.svg", import.meta.url), "utf8");
  const line = readFileSync(new URL("../brand/README.md", import.meta.url), "utf8").split("\n").find((l) => l.startsWith("`icons.svg`")) ?? "";
  const names = [...line.matchAll(/`([a-z]+)`/g)].map((m) => m[1]);
  assert.ok(names.includes("table") && names.includes("chart") && names.includes("box"));
  for (const name of names) assert.match(sprite, new RegExp(`<symbol id="fds-${name}" `), name);
});

test("the header adds a sign-in step to an auth error, and shows a project picker only when there are projects", () => {
  assert.equal(explain("agent exited"), "agent exited");
  assert.equal(explain("Authentication required"), "Authentication required. Sign in first: run `claude` and type /login, or set ANTHROPIC_API_KEY. Then restart the Wizard.");
  assert.equal(projectPicker({ projects: [] } as unknown as State, () => undefined), nothing);
  assert.notEqual(projectPicker({ projects: [{ name: "demo" }], project: "demo" } as unknown as State, () => undefined), nothing);
});

test("the Terminal tab shows only commands, each with its output and status", () => {
  const tool = (id: string, kind: "execute" | "read", title: string, output: string, status = "completed") => ({ kind: "tool" as const, id, title, tool: kind, status, output, paths: [] });
  assert.equal(terminalText([]), "");
  const text = terminalText([tool("a", "read", "Read README.md", "# Demo"), tool("b", "execute", "npm test", "# pass 3\n\n# fail 0\n"), tool("c", "execute", "npm run lint", "", "failed")]);
  assert.equal(text, "\x1b[1m$ npm test\x1b[0m\r\n# pass 3\r\n# fail 0\r\n[completed]\r\n\r\n\x1b[1m$ npm run lint\x1b[0m\r\n[failed]\r\n");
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

test("the Update button shows for a newer version until it is skipped or put off, and About says where you stand", () => {
  const latest = { version: "0.2.0", url: "https://github.com/o/r/releases/tag/v0.2.0", notes: ["Fixes"] };
  const view = { current: "0.1.0", allowed: true, on: true, latest };
  const state = reduce(initial, { type: "update", data: view });
  assert.equal(notice(state.update)?.version, "0.2.0");
  assert.equal(notice(state.update, "0.2.0"), undefined);
  assert.equal(notice({ ...view, skipped: "0.2.0" }), undefined);
  assert.equal(notice({ ...view, on: false }), undefined);
  assert.equal(aboutText(view), "Version 0.2.0 is out.");
  assert.equal(aboutText({ ...view, latest: undefined }), "You have the latest version.");
  assert.equal(aboutText({ ...view, on: false }), "Update checks are off. Turn them on in Settings.");
  assert.equal(aboutText({ ...view, allowed: false, on: false, why: "Checks run in the installed app." }), "Checks run in the installed app.");
  assert.equal(aboutText(undefined), "");
});
