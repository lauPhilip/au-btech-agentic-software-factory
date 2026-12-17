// Feature test for motion: the real Wizard keeps the Motion setting from Settings, and Off, or System with reduced motion on the computer,
// stops every animation. A page window zooms open and closed, and the Waiting buttons flash when the lead asks to start a thread;
// with Workbench removed from the taskbar, Desktop flashes instead.
// The logo smokes while a thread works, and Stop all dims it. The lead box caret (only while the lead works, with a "Lead is working…" hint), the busy ticker and the checks bar run on real states.
// The Numbers page shows the loading ticker, with the words for screen readers, until its numbers come; a watcher set up first catches it.
// A plan step ticks in and a Verify verdict lands like a stamp. The repo has one slow check, so the checks bar can be seen, and room for 8 threads.
// Run all checks waits for the checks after the turn first: a late result from those replaced the run's bar before the test saw it on Windows.
// The taskbar light blinks while the Wizard reconnects, and the Night page fades to dusk.
// The boot screen plays on a first launch with the real lines, lets clicks through, and a key skips it; reduced motion keeps it still.
// Closing a third Wizard switches its screen off, then the window really closes.
// A second Wizard with a small token budget and a passing check, so no repair turn clears the pause, shows the budget meter fill, blink when paused and empty a bit with more budget.
// Each check waits for its element, then reads its animation name, and names the Motion setting if it is wrong.
// On Windows the app can take a while to let go of the temp repo after this test; test/feature/wizard.ts waits for it.
// Runs the real app with the fake agent; see test/feature/wizard.ts and specs/motion/proposal.md.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { openPage, openWizard, startThread, tellLead, wizardYaml, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  const slow = JSON.stringify(`"${process.execPath}" -e "setTimeout(() => {}, 1500)"`);
  wizard = await openWizard({ files: { "factory/wizard.yaml": `${wizardYaml()}max_threads: 8\nchecks:\n  - { name: slow, run: ${slow} }\n` } });
});

after(async () => {
  await wizard?.close();
});

const probe = (page: Page) =>
  page.evaluate(() => {
    const el =
      document.querySelector<HTMLElement>("#motion-probe") ?? document.body.appendChild(Object.assign(document.createElement("div"), { id: "motion-probe" }));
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

const playing = (page: Page, selector: string, pseudo = "") =>
  page.evaluate(
    ([s, p]) => [...document.querySelectorAll(s)].map((el) => getComputedStyle(el, p || null).animationName).filter((n) => n !== "none"),
    [selector, pseudo],
  );

test("the Numbers page shows the loading ticker until its numbers come", async () => {
  const { page } = wizard;
  await page.evaluate(() => {
    const w = window as unknown as { seen: string[] };
    w.seen = [];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll(".loader[role=status]"))
        w.seen.push(`${el.textContent?.trim()}|${getComputedStyle(el.querySelector(".tick b")!).animationName}`);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await openPage(page, "Numbers");
  await page.getByRole("table", { name: "Numbers" }).waitFor();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  assert.ok(seen.includes("Reading the event log|fds-tick"), `seen: ${seen.join(", ")}`);
  assert.equal(await page.getByText("Reading the event log…").count(), 0);
});

test("a page window zooms open and closed, and the Waiting buttons flash when the lead needs an OK", async () => {
  const { page } = wizard;
  await openPage(page, "Help");
  assert.deepEqual(await playing(page, ".page > .window"), ["fds-zoom-open"]);
  const closing = await page.evaluate(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="Close Help"]')?.click();
    await new Promise((done) => requestAnimationFrame(done));
    const win = document.querySelector(".page--closing > .window");
    return win ? getComputedStyle(win).animationName : "gone";
  });
  assert.equal(closing, "fds-zoom-close");
  await page.getByRole("group", { name: "Pages" }).waitFor();

  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Workbench" }).click();
  await tellLead(page, "start thread: Fix the login form");
  await page.getByRole("button", { name: "Waiting for you: 1" }).waitFor();
  await page.locator(".composer__prompt .caret").waitFor();
  assert.deepEqual(await playing(page, ".composer__prompt .caret"), []);
  assert.equal(await page.getByRole("textbox", { name: "Message the lead" }).getAttribute("placeholder"), "Lead is working…");
  assert.deepEqual(await playing(page, ".appbar__waiting"), ["fds-flash"]);
  assert.deepEqual(await playing(page, ".taskbar__item--wait"), ["fds-flash"]);
  const taskbar = page.getByRole("navigation", { name: "Taskbar" });
  await taskbar.getByRole("button", { name: "Workbench" }).click({ button: "right" });
  await page.getByRole("menu", { name: "Workbench menu" }).getByRole("menuitem", { name: "Remove from taskbar" }).click();
  await page.getByRole("group", { name: "Pages" }).waitFor();
  assert.equal(await taskbar.getByRole("button", { name: "Workbench" }).count(), 0);
  assert.equal(
    await page
      .locator(".taskbar__item--wait")
      .textContent()
      .then((t) => t?.trim()),
    "Desktop",
  );
  await page.getByRole("button", { name: "Waiting for you: 1" }).click();
  await page.locator(".taskbar__item--wait", { hasText: "Workbench" }).waitFor();
  await page.locator(".card", { hasText: "Start a thread? Fix the login form" }).getByRole("button", { name: "Decline" }).click();
  await page.locator(".composer__prompt .caret").waitFor({ state: "detached" });
  assert.equal(await page.getByRole("textbox", { name: "Message the lead" }).getAttribute("placeholder"), "Message the lead…");
});

test("the logo smokes while a thread works, a working thread ticks, and Stop all turns the lights out", async () => {
  const { page } = wizard;
  await page.locator('.smoke[data-smoke="0"]').waitFor();
  await startThread(page, "hang");
  await page.locator('.smoke[data-smoke="1"]').waitFor();
  assert.deepEqual(await playing(page, ".tick b"), ["fds-tick", "fds-tick", "fds-tick"]);
  assert.deepEqual(
    [...(await playing(page, ".appbar__brand .smoke", "::before")), ...(await playing(page, ".appbar__brand .smoke", "::after"))],
    ["fds-puff", "fds-puff"],
  );

  await page.getByRole("button", { name: "Stop all" }).click();
  await page.locator('.smoke[data-smoke="0"]').waitFor();
  assert.deepEqual(await playing(page, ".appbar__brand--off img"), ["fds-lights-out"]);
  assert.deepEqual(await playing(page, ".appbar__stopped"), ["fds-drop"]);
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Stop all" }).waitFor();
});

test("Run all checks shows a pixel bar until the results come", async () => {
  const { page } = wizard;
  await startThread(page, "check the form");
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /check the form/ })
    .click();
  await page.getByRole("tab", { name: "Diff and checks" }).click();
  await page.getByText("✓ slow").waitFor();
  await page.getByRole("button", { name: "Run all checks" }).click();
  await page.getByText("Running checks").waitFor();
  assert.deepEqual(await playing(page, ".checkbar__cells", "::before"), ["fds-fill"]);
  await page.getByText("Running checks").waitFor({ state: "detached" });
  await page.getByText("✓ slow").waitFor();
});

test("a plan step that is done ticks in, and a Verify verdict lands like a stamp", async () => {
  const { page } = wizard;
  await startThread(page, "make a plan");
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /make a plan/ })
    .first()
    .click();
  const pane = page.getByRole("region", { name: "Thread", exact: true });
  await pane.getByRole("tab", { name: "Agent" }).click();
  assert.equal(await pane.getByText("Running checks").count(), 0);
  await pane.locator(".plan__step--in_progress").waitFor({ state: "attached" });
  await pane.locator(".plan__step--completed", { hasText: "Fix the form" }).waitFor();
  assert.deepEqual(await playing(page, ".plan__step--completed:last-child, .plan__step--completed:last-child .plan__mark"), ["fds-lit", "fds-tick-in"]);

  await pane.getByText("Done: make a plan", { exact: true }).waitFor();
  await pane.getByRole("tab", { name: "Diff and checks" }).click();
  await pane.getByRole("button", { name: "Run all checks" }).click();
  await pane.getByText(/^At commit [0-9a-f]{7}$/).waitFor();
  await pane.getByRole("button", { name: "Verify", exact: true }).click();
  await pane.getByText(/^Verdict: verified at [0-9a-f]{7}$/).waitFor();
  assert.deepEqual(await playing(page, ".stamp"), ["fds-stamp"]);
});

test("the taskbar light blinks amber while the Wizard reconnects, and the Night page fades to dusk", async () => {
  const { app, page } = wizard;
  const light = page.getByRole("navigation", { name: "Taskbar" }).getByRole("status");
  await light.getByText("Connected").waitFor();
  assert.deepEqual(await playing(page, ".taskbar__link .led"), []);
  const socket = (data: boolean) =>
    app.evaluate(({ BrowserWindow }, up) => BrowserWindow.getAllWindows()[0].webContents.send("wizard:event", { type: "socket", data: up }), data);
  await socket(false);
  await light.getByText("Reconnecting").waitFor();
  assert.deepEqual(await playing(page, ".taskbar__link--lost .led"), ["fds-blink"]);
  await socket(true);
  await light.getByText("Connected").waitFor();

  await openPage(page, "Triggers");
  assert.deepEqual(await playing(page, ".page--night > .window > .window__title"), ["fds-dusk"]);
  assert.deepEqual(await playing(page, ".page--night .window__title h2", "::after"), ["fds-moon"]);
});

const boot = async (page: Page) => {
  await page.evaluate(() => localStorage.removeItem("wizard.booted"));
  await page.reload();
  return page.locator(".boot");
};

test("a first launch plays the boot screen with the real lines, lets clicks through, and a key skips it", async () => {
  const { page } = wizard;
  const screen = await boot(page);
  await screen.getByText(/OPENING REPO \.+ \S+/).waitFor();
  assert.deepEqual(await screen.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).pointerEvents]), ["fds-crt-on", "none"]);
  await screen.getByText(/READING RULES \.+ \d+ ZONES/).waitFor();
  await screen.waitFor({ state: "detached", timeout: 10000 });
  assert.equal(await page.evaluate(() => localStorage.getItem("wizard.booted")), "1");

  const again = await boot(page);
  await again.waitFor();
  await page.keyboard.press("Shift");
  await again.waitFor({ state: "detached", timeout: 2000 });

  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await boot(page);
  await still.getByText(/OPENING REPO/).waitFor();
  assert.equal(await still.evaluate((el) => getComputedStyle(el).animationName), "none");
  await still.waitFor({ state: "detached", timeout: 10000 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("the budget meter fills with each turn, blinks when the budget is hit, and empties a bit when budget is added", async () => {
  const ok = JSON.stringify(`"${process.execPath}" -e ""`);
  const usage = `budget:\n  thread_tokens: 4000\nchecks:\n  - { name: lint, run: ${ok}, related: ${ok} }\n`;
  const paid = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": wizardYaml({ claude: { FAKE_USAGE: "yes" } }) + usage } });
  try {
    const { page } = paid;
    await startThread(page, "spend tokens");
    await page
      .getByRole("list", { name: "Threads" })
      .getByRole("button", { name: /spend tokens/ })
      .click();
    const pane = page.getByRole("region", { name: "Thread", exact: true });
    await pane.getByRole("img", { name: "Budget: 4 of 12 used" }).waitFor();
    for (const text of ["one more", "and one more"]) {
      await pane.getByRole("textbox", { name: "Follow up" }).fill(text);
      await pane.getByRole("button", { name: "Send", exact: true }).click();
      await pane.getByText(`Done: ${text}`, { exact: true }).waitFor();
    }
    await pane.getByRole("img", { name: "Budget: paused" }).waitFor();
    const [name, why] = await pane
      .locator(".meter--hit")
      .evaluate((el) => [
        getComputedStyle(el).animationName,
        `motion ${document.documentElement.dataset.motion}, reduce ${matchMedia("(prefers-reduced-motion: reduce)").matches}`,
      ]);
    assert.equal(name, "fds-blink", why);
    await pane.getByRole("button", { name: "Add budget" }).dispatchEvent("click");
    await pane.getByRole("img", { name: "Budget: 6 of 12 used" }).waitFor();
  } finally {
    await paid.close();
  }
});

test("closing the Wizard switches the screen off, then the window closes", async () => {
  const quit = await openWizard();
  try {
    const { app, page } = quit;
    await page.locator(".wizard").waitFor();
    const gone = page.waitForEvent("close", { timeout: 5000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    const name = await page.locator(".wizard--off").evaluate((el) => getComputedStyle(el).animationName);
    assert.equal(name, "fds-crt-quit");
    await gone;
  } finally {
    await quit.close();
  }
});
