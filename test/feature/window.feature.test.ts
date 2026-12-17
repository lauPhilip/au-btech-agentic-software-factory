// Feature tests for the window and thread tools that had none: the header picks the project (no repo path, no Projects or Plain
// font) and the retro window buttons match the header and minimize, maximize and close the window, the Workbench has only the lead and threads columns, the Project, Settings and Help pages show the project, the log mode, the keys and where the Wizard was made, scrollbars use the retro 16px style, the message
// box grows with its text with a 44px Send beside it and the buttons stay inside a narrow lead column, the steps line says what a command does in plain words, the Terminal tab replays the command
// itself, Minimize closes the open thread, long paths in the lead chat wrap, the Workbench draws without the graphics card and fills the window as it grows, maximizes and shrinks, and a quiet agent gets a note, then a timeout.
// Order checks read the buttons again until they settle, since a drop re-renders after the drag ends.
// The Desktop: the taskbar goes to it, it survives a reload, Enter on an icon opens the Workbench and focuses its first title, Escape goes back to
// that icon and Ctrl+1 opens it again; Tab stays inside the About window.
// Desktop icons move by dragging, Alt+arrows and the menu; the order survives a reload and Ctrl+1 follows it.
// Taskbar buttons move by dragging, by Alt+arrows and from the right-click menu, the order survives a reload, Delete and
// a middle-click remove a page, so does the X that shows on hover, and Desktop stays first with no menu or X.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { drag, openPage, openWizard, pickProject, tellLead, until, wizardYaml, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": `${wizardYaml()}agent_timeout_minutes: 0.1\n` } });
});

after(async () => {
  await wizard?.close();
});

test("the header picks the project, the Workbench has the lead and threads, and the Project page shows the project", async () => {
  const { page, repo } = wizard;
  const header = page.locator(".appbar");
  await header.getByRole("combobox", { name: "Project" }).selectOption("demo");
  assert.equal(await header.getByText(repo).count(), 0);
  assert.deepEqual(await page.getByRole("navigation", { name: "Menu" }).getByRole("button").allTextContents(), ["Stop all", "Reload", "About"]);
  assert.deepEqual(await page.locator("main.desktop > *").evaluateAll((els) => els.map((e) => e.tagName.toLowerCase())), ["wizard-lead", "wizard-threads"]);
  const bar = await page.evaluate(() => {
    const box = Object.assign(document.createElement("div"), { style: "overflow: scroll; width: 100px; height: 100px" });
    document.body.append(box);
    const width = box.offsetWidth - box.clientWidth;
    box.remove();
    return width;
  });
  assert.equal(bar, 16);
  const caption = page.getByRole("navigation", { name: "Window" });
  assert.deepEqual(await caption.getByRole("button").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label"))), ["Minimize", "Maximize", "Close"]);
  const face = (sel: string) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => getComputedStyle(e).backgroundColor);
  assert.equal(await face(".caption__button"), await face(".appbar"));
  assert.equal(await page.locator(".appbar").evaluate((e) => e.getBoundingClientRect().bottom), 48);
  await wizard.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0] as unknown as Record<string, unknown>;
    const calls: string[] = ((globalThis as unknown as { calls: string[] }).calls = []);
    for (const name of ["minimize", "maximize", "close"]) win[name] = () => calls.push(name);
  });
  for (const name of ["Minimize", "Maximize", "Close"]) await caption.getByRole("button", { name }).click();
  assert.deepEqual(
    await until(
      () => wizard.app.evaluate(() => (globalThis as unknown as { calls: string[] }).calls),
      (c) => c.length === 3,
    ),
    ["minimize", "maximize", "close"],
  );
  await wizard.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0] as unknown as Record<string, unknown>;
    for (const name of ["minimize", "maximize", "close"]) delete win[name];
  });
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  await page.getByRole("group", { name: "Pages" }).getByRole("button", { name: "Project" }).click();
  const project = page.locator("main.page");
  await project.getByRole("heading", { name: "Repos" }).waitFor();
  await project.getByRole("combobox", { name: "Agent for this project" }).waitFor();
  await openPage(page, "Settings");
  await page.locator("main.page").getByText("On this computer only. Nothing is sent anywhere.", { exact: false }).waitFor();
  await openPage(page, "Help");
  await page
    .locator("main.page")
    .getByText(/Factory Wizard \d+\.\d+/)
    .waitFor();
  await page.locator("main.page").getByText("Made at the Department of Business Development and Technology, Aarhus University.").waitFor();
  await page.locator("main.page").getByText("go back to the Desktop").waitFor();
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Workbench" }).click();
});

test("the taskbar opens the Desktop, which survives a reload, and its icons and keys open the Workbench", async () => {
  const { page } = wizard;
  const taskbar = page.getByRole("navigation", { name: "Taskbar" });
  const icons = page.getByRole("group", { name: "Pages" });
  await taskbar.getByRole("button", { name: "Desktop" }).click();
  await icons.waitFor();
  assert.equal(await page.locator("wizard-lead").count(), 0);
  assert.equal(await taskbar.getByRole("button", { name: "Desktop" }).getAttribute("aria-pressed"), "true");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Reload" }).click();
  await icons.waitFor();
  await icons.getByRole("button", { name: "Workbench" }).focus();
  await page.keyboard.press("End");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Help");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await page.locator("wizard-lead").waitFor();
  assert.equal(await taskbar.getByRole("button", { name: "Workbench" }).getAttribute("aria-pressed"), "true");
  const focused = () => page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.textContent?.trim()}`);
  assert.match(await until(focused, (f) => f.startsWith("H2")), /^H2 Lead/);
  await page.locator("body").press("Escape");
  await icons.waitFor();
  assert.equal(await until(focused, (f) => f === "BUTTON Workbench"), "BUTTON Workbench");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "About" }).click();
  assert.equal(await focused(), "BUTTON Close");
  await page.keyboard.press("Tab");
  assert.equal(await focused(), "A Read the docs");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(), "BUTTON Close");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+1");
  await page.locator("wizard-lead").waitFor();
  const bottom = await taskbar.evaluate((bar) => innerHeight - bar.getBoundingClientRect().bottom);
  assert.ok(bottom < 2);
});

test("Desktop icons move by dragging, Alt+arrows and the menu, the order survives a reload, and Ctrl+1 follows it", async () => {
  const { page } = wizard;
  const icons = page.getByRole("group", { name: "Pages" });
  const names = () =>
    icons
      .getByRole("button")
      .allTextContents()
      .then((all) => all.map((n) => n.trim()));
  const order = async (want: string[]) => assert.deepEqual(await until(names, (got) => JSON.stringify(got) === JSON.stringify(want)), want);
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  const before = await names();
  assert.deepEqual(before.slice(0, 2), ["Workbench", "Project"]);
  await drag(page, icons.getByRole("button", { name: "Help" }), icons.getByRole("button", { name: "Workbench" }));
  await order(["Help", ...before.filter((n) => n !== "Help")]);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Reload" }).click();
  await icons.getByRole("button", { name: "Help" }).waitFor();
  assert.equal((await until(names, (n) => n[0] === "Help"))[0], "Help");
  await page.keyboard.press("Control+1");
  await page
    .locator("main.page")
    .getByText(/Factory Wizard \d+\.\d+/)
    .waitFor();
  await page.locator("body").press("Escape");
  await icons.getByRole("button", { name: "Help" }).focus();
  await page.keyboard.press("Alt+ArrowRight");
  assert.deepEqual((await until(names, (n) => n[1] === "Help")).slice(0, 2), ["Workbench", "Help"]);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Help");
  await icons.getByRole("button", { name: "Help" }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Help icon menu" });
  await menu.getByRole("menuitem", { name: "Move left" }).click();
  assert.equal((await until(names, (n) => n[0] === "Help"))[0], "Help");
  await page.keyboard.press("Alt+End");
  await order(before);
  await page.keyboard.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Move left" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await menu.count(), 0);
  await icons.waitFor();
});

test("taskbar buttons move by dragging, Alt+arrows and the menu, Delete and middle-click remove them, and Desktop stays first", async () => {
  const { page } = wizard;
  const taskbar = page.getByRole("navigation", { name: "Taskbar" });
  const names = () =>
    taskbar
      .getByRole("button")
      .allTextContents()
      .then((all) => all.map((n) => n.trim()));
  const order = async (want: string[]) => assert.deepEqual(await until(names, (got) => JSON.stringify(got) === JSON.stringify(want)), want);
  await openPage(page, "Project");
  await openPage(page, "Help");
  const before = await names();
  assert.ok(before.length >= 3);
  const last = before.at(-1)!;
  await drag(page, taskbar.getByRole("button", { name: last }), taskbar.getByRole("button", { name: before[1] }));
  await order(["Desktop", last, ...before.slice(1, -1)]);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Reload" }).click();
  await taskbar.getByRole("button", { name: last }).waitFor();
  await order(["Desktop", last, ...before.slice(1, -1)]);
  await taskbar.getByRole("button", { name: last }).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  assert.equal((await names())[0], "Desktop");
  for (let i = 1; i < before.length - 1; i++) await page.keyboard.press("Alt+ArrowRight");
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() !== "Desktop");
  await order(before);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), last);
  await taskbar.getByRole("button", { name: last }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: `${last} menu` });
  assert.equal(await menu.getByRole("menuitem", { name: "Move right" }).isDisabled(), true);
  await menu.getByRole("menuitem", { name: "Move left" }).click();
  assert.equal(await menu.count(), 0);
  assert.equal((await until(names, (n) => n.indexOf(last) === before.length - 2)).indexOf(last), before.length - 2);
  await taskbar.getByRole("button", { name: last }).press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Move left" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await menu.count(), 0);
  await taskbar.getByRole("button", { name: "Desktop" }).click({ button: "right" });
  assert.equal(await page.getByRole("menu").count(), 0);
  await taskbar.getByRole("button", { name: last }).press("Delete");
  await taskbar.getByRole("button", { name: last }).waitFor({ state: "detached" });
  await taskbar.getByRole("button", { name: "Project" }).click({ button: "middle" });
  await taskbar.getByRole("button", { name: "Project" }).waitFor({ state: "detached" });
  await order(before.filter((n) => n !== last && n !== "Project"));
  const slot = taskbar.locator(".taskbar__slot", { has: page.getByRole("button", { name: "Workbench" }) });
  await page.mouse.move(0, 0);
  assert.equal(await slot.locator(".taskbar__close").isVisible(), false);
  await slot.hover();
  await slot.locator(".taskbar__close").click();
  await taskbar.getByRole("button", { name: "Workbench" }).waitFor({ state: "detached" });
  await order(before.filter((n) => ![last, "Project", "Workbench"].includes(n)));
  await openPage(page, "Workbench");
});

test("the Terminal tab replays the commands the agent ran, with their output", async () => {
  const { page } = wizard;
  await pickProject(page);
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: run tests");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.locator("wizard-lead").evaluate((lead: HTMLElement) => (lead.style.maxWidth = "320px"));
  const body = (await page.locator("wizard-lead .window__body").boundingBox())!;
  for (const button of await page.locator("wizard-lead .composer .button, wizard-lead .composer-jobs .button").all()) {
    const box = (await button.boundingBox())!;
    assert.ok(box.x + box.width <= body.x + body.width);
  }
  const field = page.getByRole("textbox", { name: "Message the lead" });
  await field.fill("one line");
  const one = (await field.boundingBox())!.height;
  await field.fill("line\n".repeat(5) + "last line");
  const grown = (await page.locator("wizard-lead .composer__box").boundingBox())!;
  const send = (await page.getByRole("button", { name: "Send", exact: true }).boundingBox())!;
  assert.ok(one <= 46 && grown.height > one * 3);
  assert.ok(send.height >= 44 && send.x >= grown.x + grown.width && Math.abs(send.y + send.height - (grown.y + grown.height)) <= 1);
  await field.fill("");
  await page.locator("wizard-lead").evaluate((lead: HTMLElement) => (lead.style.maxWidth = ""));
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /run tests/ })
    .click();
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByText("Done: run tests").waitFor();
  await pane.getByText("✓ 1 step · last: Running tests").waitFor();
  await pane.getByRole("tab", { name: "Terminal" }).click();
  await pane.getByText("$ npm test").waitFor();
  await pane.getByText("# pass 3").waitFor();
  await pane.getByRole("button", { name: "Minimize thread" }).click();
  await page.getByText("Pick a thread to see its work", { exact: false }).waitFor();
  assert.equal(await page.locator(".desktop--thread").count(), 0);
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /run tests/ })
    .click();
  await pane.getByRole("button", { name: "Minimize thread" }).waitFor();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /run tests/ })
    .click();
  await page.getByText("Pick a thread to see its work", { exact: false }).waitFor();
});

test("long file paths in the lead chat wrap inside the box, also in a narrow lead column", async () => {
  const { page } = wizard;
  const path = `C:/Users/someone/factory-test/eshop/.factory/worktrees/${"basket-totals-".repeat(12)}cc4be1/src/Web/Pages/Basket/BasketViewModel.cs`;
  await page.locator("wizard-lead").evaluate((lead: HTMLElement) => (lead.style.maxWidth = "420px"));
  await tellLead(page, path);
  const lead = page.locator("wizard-lead");
  await lead.getByText(`Done: ${path}`).waitFor();
  const list = lead.getByRole("list", { name: "Transcript" });
  assert.equal(await list.evaluate((l) => l.scrollWidth - l.clientWidth), 0);
  await lead.evaluate((l: HTMLElement) => (l.style.maxWidth = ""));
});

test("the Workbench fills the window when it grows, is maximized, restored and made smaller", async () => {
  const { app, page } = wizard;
  const caption = page.getByRole("navigation", { name: "Window" });
  const fills = async (label: string) => {
    const [w, h] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize());
    const read = () =>
      page.evaluate(() => {
        const box = document.querySelector(".wizard")!.getBoundingClientRect();
        const bar = document.querySelector(".taskbar")!.getBoundingClientRect();
        return [innerWidth, innerHeight, Math.round(box.width), Math.round(box.height), Math.round(bar.bottom)];
      });
    assert.deepEqual(await until(read, (got) => got.join() === [w, h, w, h, h].join()), [w, h, w, h, h], label);
  };
  const status = await app.evaluate(({ app }) => app.getGPUFeatureStatus());
  assert.match(status.gpu_compositing, /^disabled/);
  await fills("at the start");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1800, 1000));
  await fills("after it grows");
  await caption.getByRole("button", { name: "Maximize" }).click();
  await fills("maximized");
  await caption.getByRole("button", { name: "Maximize" }).click();
  await fills("restored");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 700));
  await fills("smaller");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
});

test("a quiet agent gets a note at half the timeout, then a timeout that stops its turn", async () => {
  const { page } = wizard;
  await page.getByRole("textbox", { name: "Message the lead" }).fill("hang");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText(/no reply for [3-5] s/).waitFor();
  await page.getByText("No answer from the agent in 6 seconds", { exact: false }).waitFor();
});
