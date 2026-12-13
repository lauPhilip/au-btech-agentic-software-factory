// Tests for motion in Factory Wizard: the Motion setting, and the built styles that stop every animation when motion is off or reduced
// and pause it while the window is hidden. See specs/motion/proposal.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "sass";
import { motionOn, readMotion } from "../wizard/ui/motion.ts";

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
