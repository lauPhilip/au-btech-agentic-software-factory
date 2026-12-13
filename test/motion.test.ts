// Tests for motion in Factory Wizard: the Motion setting, and the built styles that stop every animation when motion is off or reduced
// and pause it while the window is hidden. See specs/motion/proposal.md.
// Also: page windows zoom in 3 steps and only wait to close when motion is on, and the waiting buttons flash 3 times.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "sass";
import { CLOSE_MS, closeDelay, motionOn, readMotion } from "../wizard/ui/motion.ts";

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
