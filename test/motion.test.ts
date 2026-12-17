// Tests for motion in Factory Wizard: the Motion setting, and the built styles that stop every animation when motion is off or reduced
// and pause it while the window is hidden. See specs/motion/proposal.md.
// Also: page windows zoom in 3 steps and only wait to close when motion is on, and the waiting buttons flash 3 times.
// And: the boot screen lines come from the real state, the first launch plays in full and later starts short, and any key skips it. Closing switches the screen off.
// And: the logo smokes more with more agents at work, never while stopped, and Stop all dims it. The checks bar, busy ticker and lead box caret, the loading ticker that replaces loading text, the Verify stamp and plan ticks, and the budget meter. The connection light and the Night page dusk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "sass";
import { budgetCells, CLOSE_MS, closeDelay, motionOn, readMotion, smokeLevel } from "../wizard/ui/motion.ts";
import { BUDGET_GAP } from "../wizard/ui/blocked.ts";
import { link } from "../wizard/ui/desktop.ts";
import { Boot, bootLines, FOLD_MS, HOLD_MS, lineText, MAX_MS, QUIT_MS, SHORT_MS } from "../wizard/ui/boot.ts";
import type { ConversationView, State } from "../wizard/ui/types.ts";
import type { TemplateResult } from "lit";
import { busy, loader, note } from "../wizard/ui/loader.ts";
import { numbersView } from "../wizard/ui/numbers.ts";
import { morningView } from "../wizard/ui/morning.ts";
import { triggersPage } from "../wizard/ui/triggers.ts";
import { deliverTab } from "../wizard/ui/deliver.ts";
import { replayView } from "../wizard/ui/replay.ts";
import { readinessBox } from "../wizard/ui/readiness.ts";
import { updateSettings } from "../wizard/ui/update.ts";
import { initial, reduce } from "../wizard/ui/state.ts";

const css = compile("wizard/ui/wizard.scss").css;

test("the Motion setting falls back to System, and System follows the computer", () => {
  assert.equal(readMotion(null), "system");
  assert.equal(readMotion("loud"), "system");
  assert.equal(readMotion("off"), "off");
  assert.equal(motionOn("system", false), true);
  assert.equal(motionOn("system", true), false);
  assert.equal(motionOn("on", true), true);
  assert.equal(motionOn("off", false), false);
});

test("the styles stop motion when it is off or reduced, and pause it while hidden", () => {
  assert.match(css, /:root\[data-motion=off\] \*/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root:not\(\[data-motion=on\]\)/);
  assert.match(css, /:root\[data-hidden\] \*[^{]*\{\s*animation-play-state: paused !important/);
});

test("page windows zoom in 3 steps, and a closing page waits only when motion is on", () => {
  assert.equal(closeDelay(true), CLOSE_MS);
  assert.equal(closeDelay(false), 0);
  assert.match(css, /\.page > \.window \{[^}]*animation: fds-zoom-open 120ms steps\(3\) both/);
  assert.match(css, /\.page--closing > \.window \{[^}]*fds-zoom-close 120ms steps\(3\) forwards/);
  assert.ok(CLOSE_MS <= 200);
});

test("the Waiting button and the Workbench taskbar button flash 3 times, under 3 flashes a second", () => {
  assert.match(css, /\.appbar__waiting \{\s*animation: fds-flash 0\.9s steps\(1\) 3/);
  assert.match(css, /\.taskbar__item--wait \{[^}]*animation: fds-flash 0\.9s steps\(1\) 3/);
});

test("the logo smokes more with more agents at work, up to 3, and never while the factory is stopped", () => {
  const at = (state: ConversationView["state"]) => ({ state }) as ConversationView;
  assert.equal(smokeLevel({ leads: {}, threads: {} }), 0);
  assert.equal(smokeLevel({ leads: { l: at("working") }, threads: { a: at("idle") } }), 1);
  assert.equal(smokeLevel({ leads: { l: at("working") }, threads: { a: at("working"), b: at("working"), c: at("working") } }), 3);
  assert.equal(smokeLevel({ leads: { l: at("working") }, threads: {}, stopped: "Stopped." }), 0);
  assert.match(css, /\.smoke\[data-smoke="3"\]::before \{\s*animation: fds-puff 0\.8s steps\(6\) infinite/);
  assert.match(css, /\.appbar__brand--off img \{\s*filter: [^;]+;\s*animation: fds-lights-out 240ms steps\(2\)/);
});

test("checks fill a 12-step pixel bar, working threads tick, slower when quiet, and the lead box has a prompt sign with a still caret", () => {
  assert.match(css, /\.checkbar__cells::before \{[^}]*animation: fds-fill 1\.2s steps\(12\) infinite/);
  assert.match(css, /\.tick b \{[^}]*animation: fds-tick 0\.9s steps\(1\) infinite/);
  assert.match(css, /\.tick--quiet b \{[^}]*animation-duration: 2\.4s/);
  assert.match(css, /\.composer__prompt \{[^}]*font: 20px/);
  assert.doesNotMatch(css, /\.lead__caret|\.caret--idle/);
});

test("a verdict lands like a stamp in 2 frames, and a done plan step ticks in and lights up once", () => {
  assert.match(css, /\.stamp \{[^}]*transform: rotate\(-2deg\);\s*animation: fds-stamp 120ms steps\(2\)/);
  assert.match(css, /\.plan__step--completed \{\s*animation: fds-lit 0\.6s steps\(2\)/);
  assert.match(css, /\.plan__step--completed \.plan__mark \{[^}]*animation: fds-tick-in 80ms steps\(2\)/);
});

test("the budget meter shows the larger share of the minutes or tokens cap, and is full only when the budget is hit", () => {
  const usage = { seconds: 15 * 60, tokens: 1500, turns: 2 };
  assert.equal(budgetCells({}), 0);
  assert.equal(budgetCells({ usage, budget: { minutes: 60, tokens: 0 } }), 3);
  assert.equal(budgetCells({ usage, budget: { minutes: 60, tokens: 2000 } }), 9);
  assert.equal(budgetCells({ usage, budget: { minutes: 0, tokens: 1000 } }), 12);
  assert.equal(budgetCells({ usage, budget: { minutes: 60, tokens: 0 }, gap: `${BUDGET_GAP}: 60 of 60 agent minutes.` }), 12);
  assert.equal(budgetCells({ usage, budget: { minutes: 60, tokens: 0 }, gap: "Checks still fail after 3 tries" }), 3);
  assert.match(css, /\.meter--hit \{\s*animation: fds-blink 0\.5s steps\(1\) 2/);
});

test("the connection light blinks amber while the Wizard reconnects, and the Night page title fades to dusk in 4 steps", () => {
  assert.deepEqual(link(true), { cls: "taskbar__link", text: "Connected" });
  assert.deepEqual(link(false), { cls: "taskbar__link taskbar__link--lost", text: "Reconnecting" });
  assert.match(css, /\.taskbar__link--lost \.led \{[^}]*animation: fds-blink 1s steps\(1\) infinite/);
  assert.match(css, /\.page--night > \.window > \.window__title \{[^}]*animation: fds-dusk 480ms steps\(4\)/);
});

const agent = (state: string) => ({ name: "fake", local: false, state, accounts: [], methods: [] });
const loaded: State = {
  ...initial,
  repo: "/home/me/shop-app",
  setup: [{ name: "git", ok: true, fix: "" }],
  factory: { autonomy: { zones: [{}, {}] as never }, connectors: [] },
  agents: [agent("authenticated")],
  github: { installed: true, signedIn: true },
};

test("the boot lines say what the Wizard loaded, and a part that needs you shows the fix", () => {
  assert.deepEqual(
    bootLines(initial, false).map((l) => l.mark),
    ["wait", "wait", "wait", "wait"],
  );
  assert.deepEqual(bootLines(loaded, true).map(lineText), [
    "OPENING REPO .......... shop-app",
    "CHECKING SETUP ........ OK",
    "READING RULES ......... 2 ZONES",
    "LOADING CONNECTORS .... 0 FOUND",
    "FINDING AGENTS ........ 1 READY",
    "GITHUB ................ SIGNED IN",
  ]);
  const stuck = bootLines({ ...loaded, agents: [agent("unauthenticated")], github: { installed: true, signedIn: false } }, true);
  assert.deepEqual(
    stuck.slice(4).map((l) => [l.mark, l.value, l.fix]),
    [
      ["warn", "NONE READY", "Set up an agent on the Agents page."],
      ["warn", "NOT SIGNED IN", "Sign in from the setup bar."],
    ],
  );
  assert.equal(bootLines({ ...loaded, agents: [agent("checking")] }, true)[4].mark, "wait");
});

test("the first launch plays the boot in full, a line at a time, and folds once all lines are in", () => {
  const boot = new Boot(false, true, 0);
  assert.equal(boot.phase, "full");
  assert.equal(boot.probe, true);
  boot.step(initial, 80);
  assert.equal(boot.shown, 0);
  for (let t = 160; t <= 640; t += 80) boot.step(loaded, t);
  assert.equal(boot.shown, 6);
  assert.equal(boot.ready, true);
  boot.step(loaded, 560 + HOLD_MS);
  assert.notEqual(boot.folded, undefined);
  boot.step(loaded, 560 + HOLD_MS + FOLD_MS);
  assert.equal(boot.phase, "done");
});

test("later starts show one short line, the full lines when slow, nothing with motion off, and a key skips", () => {
  const quick = new Boot(true, true, 0);
  assert.equal(quick.phase, "short");
  assert.equal(quick.probe, false);
  quick.step(loaded, 80);
  assert.equal(quick.folded, 80);
  const slow = new Boot(true, true, 0);
  slow.step(initial, SHORT_MS);
  assert.equal(slow.phase, "full");
  slow.step(initial, MAX_MS);
  assert.equal(slow.folded, MAX_MS);
  assert.equal(new Boot(true, false, 0).phase, "done");
  const still = new Boot(false, false, 0);
  still.step(loaded, 80);
  assert.equal(still.shown, 6);
  still.skip(100);
  assert.equal(still.phase, "done");
  assert.match(css, /\.boot \{[^}]*pointer-events: none;[^}]*animation: fds-crt-on 0\.2s steps\(4\)/);
  assert.match(css, /\.boot--off \{\s*animation: fds-crt-off 0\.16s steps\(3\) forwards/);
});

test("closing the window switches the screen off to a line, then a dot, in under 400 ms", () => {
  assert.equal(reduce(initial, { type: "window.closing" }).closing, true);
  assert.ok(QUIT_MS < 400);
  assert.match(css, /\.wizard--off \{[^}]*animation: fds-crt-quit 0\.36s steps\(5\) forwards/);
  assert.match(css, /body:has\(\.wizard--off\) \{\s*background: #000/);
});

const flat = (v: unknown): string =>
  Array.isArray(v)
    ? v.map(flat).join("")
    : v && typeof v === "object" && "strings" in v
      ? (v as TemplateResult).strings.map((s, i) => s + (i < (v as TemplateResult).values.length ? flat((v as TemplateResult).values[i]) : "")).join("")
      : typeof v === "string"
        ? v
        : "";

test("loading shows the 3-block ticker, and screen readers still hear the words", () => {
  const status = flat(loader("Reading the event log"));
  assert.match(
    status,
    /<span class="loader" role="status"><span class="tick [^"]*" aria-hidden="true"><b><\/b><b><\/b><b><\/b><\/span><span class="sr-only">Reading the event log<\/span>/,
  );
  assert.match(flat(busy("Sharing")), /class="tick[^"]*" aria-hidden="true">.*<span class="sr-only">Sharing<\/span>/);
  assert.match(flat(note("Working on staging")), /role="status">.*<\/span><span>Working on staging<\/span>/);
  for (const view of [numbersView(undefined, () => undefined), morningView(undefined, () => undefined)]) {
    assert.match(flat(view), /role="status">.*sr-only">Reading the event log</);
    assert.doesNotMatch(flat(view), /…/);
  }
  const pages: [TemplateResult, string][] = [
    [triggersPage(undefined, null, () => undefined), "Reading the triggers"],
    [deliverTab(undefined, () => undefined), "Loading environments"],
    [updateSettings(undefined, () => undefined), "Checking for updates"],
  ];
  for (const [view, words] of pages) assert.match(flat(view), new RegExp(`role="status">.*sr-only">${words}<`));
  assert.match(flat(deliverTab({ environments: [], running: "staging" }, () => undefined)), /role="status">.*<span>Working on staging<\/span>/);
  assert.match(flat(replayView({ runs: [], running: true }, () => undefined)), /aria-busy=.*class="tick.*sr-only">Replaying</);
  assert.match(flat(readinessBox([], () => undefined, true)), /role="status">.*<span>Trying each check\. This can take a few minutes\.<\/span>/);
  assert.match(css, /\.loader \{\s*display: inline-flex;/);
});
