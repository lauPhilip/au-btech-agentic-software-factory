// Tests for the Wizard desktop: which page opens first, keys and taskbar moves between pages, and the first-run steps and Today list.
import type { State } from "../wizard/ui/types.ts";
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
    ["project", "project", undefined, "workbench"],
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
