// Feature test for motion: the real Wizard keeps the Motion setting from Settings, and Off, or System with reduced motion on the computer,
// stops every animation. Runs the real app with the fake agent; see test/feature/wizard.ts and specs/motion/proposal.md.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { openPage, openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard();
});

after(async () => {
  await wizard?.close();
});

const probe = (page: Page) => page.evaluate(() => {
  const el = document.querySelector<HTMLElement>("#motion-probe") ?? document.body.appendChild(Object.assign(document.createElement("div"), { id: "motion-probe" }));
  el.style.animation = "probe 1s infinite";
  return getComputedStyle(el).animationName;
});

test("the Motion setting is kept, and Off or reduced motion stop every animation", async () => {
  const { page } = wizard;
  await openPage(page, "Settings");
  const motion = page.getByRole("combobox", { name: "Motion" });
  assert.equal(await motion.inputValue(), "system");
  assert.equal(await probe(page), "probe");

  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await probe(page), "none");
  await motion.selectOption("on");
  assert.equal(await probe(page), "probe");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await motion.selectOption("off");
  assert.equal(await probe(page), "none");
  assert.equal(await page.evaluate(() => localStorage.getItem("wizard.motion")), "off");
  await page.reload();
  await page.waitForSelector("wizard-app");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), "off");
  assert.equal(await probe(page), "none");
});
