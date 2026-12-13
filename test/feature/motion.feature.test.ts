// Feature test for motion: the real Wizard keeps the Motion setting from Settings, and Off, or System with reduced motion on the computer,
// stops every animation. A page window zooms open and closed, and the Waiting buttons flash when the lead asks to start a thread.
// The logo smokes while the lead works, and Stop all dims it. On Windows the app can take a while to let go of the temp repo after this test;
// test/feature/wizard.ts waits for it. Runs the real app with the fake agent; see test/feature/wizard.ts and specs/motion/proposal.md.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { openPage, openWizard, tellLead, type Wizard } from "./wizard.ts";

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
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), "off");
  await motion.selectOption("system");
});

const playing = (page: Page, selector: string) => page.evaluate((s) => [...document.querySelectorAll(s)].flatMap((el) => el.getAnimations()).map((a) => (a as CSSAnimation).animationName), selector);

test("a page window zooms open and closed, and the Waiting buttons flash when the lead needs an OK", async () => {
  const { page } = wizard;
  await openPage(page, "Help");
  assert.deepEqual(await playing(page, ".page > .window"), ["fds-zoom-open"]);
  await page.getByRole("button", { name: "Close Help" }).click();
  assert.deepEqual(await playing(page, ".page--closing > .window"), ["fds-zoom-close"]);
  await page.getByRole("group", { name: "Pages" }).waitFor();

  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Workbench" }).click();
  await tellLead(page, "start thread: Fix the login form");
  await page.getByRole("button", { name: "Waiting for you: 1" }).waitFor();
  assert.deepEqual(await playing(page, ".appbar__waiting"), ["fds-flash"]);
  assert.deepEqual(await playing(page, ".taskbar__item--wait"), ["fds-flash"]);
  await page.locator(".card", { hasText: "Start a thread? Fix the login form" }).getByRole("button", { name: "Decline" }).click();
  await page.locator("wizard-lead").getByRole("heading", { name: /· idle$/ }).waitFor();
});

test("the logo smokes while the lead works, and Stop all turns its lights out", async () => {
  const { page } = wizard;
  const smoke = page.locator(".appbar__brand .smoke");
  await page.locator('.smoke[data-smoke="0"]').waitFor();
  await tellLead(page, "hang");
  await page.locator('.smoke[data-smoke="1"]').waitFor();
  assert.deepEqual(await smoke.evaluate((el) => el.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName)), ["fds-puff", "fds-puff"]);

  await page.getByRole("button", { name: "Stop all" }).click();
  await page.locator('.smoke[data-smoke="0"]').waitFor();
  assert.deepEqual(await playing(page, ".appbar__brand--off img"), ["fds-lights-out"]);
  assert.deepEqual(await playing(page, ".appbar__stopped"), ["fds-drop"]);
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Stop all" }).waitFor();
});
