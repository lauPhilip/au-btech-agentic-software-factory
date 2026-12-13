// Tests for motion in Factory Wizard: the Motion setting, and the built styles that stop every animation when motion is off or reduced
// and pause it while the window is hidden. See specs/motion/proposal.md.
// Also: page windows zoom in 3 steps and only wait to close when motion is on, and the waiting buttons flash 3 times.
// And: the logo smokes more with more agents at work, never while stopped, and Stop all dims it. The checks bar, busy ticker and caret, the Verify stamp and plan ticks, and the budget meter. The connection light and the Night page dusk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "sass";
import { budgetCells, CLOSE_MS, closeDelay, motionOn, readMotion, smokeLevel } from "../wizard/ui/motion.ts";
import { BUDGET_GAP } from "../wizard/ui/blocked.ts";
import { link } from "../wizard/ui/desktop.ts";
import type { ConversationView } from "../wizard/ui/types.ts";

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

test("checks fill a 12-step pixel bar, working threads tick, slower when quiet, and the idle lead caret blinks", () => {
  assert.match(css, /\.checkbar__cells::before \{[^}]*animation: fds-fill 1\.2s steps\(12\) infinite/);
  assert.match(css, /\.tick b \{[^}]*animation: fds-tick 0\.9s steps\(1\) infinite/);
  assert.match(css, /\.tick--quiet b \{[^}]*animation-duration: 2\.4s/);
  assert.match(css, /\.caret--idle \{\s*animation: fds-blink 1\.06s steps\(1\) infinite/);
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
