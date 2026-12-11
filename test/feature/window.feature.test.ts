// Feature tests for the window and thread tools that had none: the header picks the project (no repo path, no Projects or Plain
// font) and the Project page shows it, « collapses the column to a thin strip and the choice survives a reload, scrollbars use the retro 16px style, the Classify
// button stays inside a narrow lead column, the steps line says what a command does in plain words, the Terminal tab replays the command
// itself, Minimize closes the open thread, and a quiet agent gets a note, then a timeout.
// The Desktop: the taskbar goes to it, it survives a reload, Enter on an icon opens the Workbench, Escape goes back and Ctrl+1 opens it again.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openWizard, wizardYaml, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": `${wizardYaml()}agent_timeout_minutes: 0.1\n` } });
});

after(async () => {
  await wizard?.close();
});

test("the header picks the project, and « collapses the column across a reload", async () => {
  const { page, repo } = wizard;
  const header = page.locator(".appbar");
  await header.getByRole("combobox", { name: "Project" }).selectOption("demo");
  await page.getByRole("list", { name: "Projects" }).locator('button[aria-current="true"]', { hasText: "demo" }).waitFor();
  assert.equal(await header.getByText(repo).count(), 0);
  assert.deepEqual(await page.getByRole("navigation", { name: "Menu" }).getByRole("button").allTextContents(), ["Stop all", "Reload", "About"]);
  await page.getByRole("button", { name: "Hide projects" }).click();
  await page.getByRole("button", { name: "Show projects" }).waitFor();
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Reload" }).click();
  await page.getByRole("button", { name: "Show projects" }).waitFor();
  assert.ok((await page.locator("wizard-projects").boundingBox())!.width < 60);
  const bar = await page.evaluate(() => {
    const box = Object.assign(document.createElement("div"), { style: "overflow: scroll; width: 100px; height: 100px" });
    document.body.append(box);
    const width = box.offsetWidth - box.clientWidth;
    box.remove();
    return width;
  });
  assert.equal(bar, 16);
  await page.getByRole("button", { name: "Show projects" }).click();
  await page.getByRole("button", { name: "Hide projects" }).waitFor();
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  await page.getByRole("group", { name: "Pages" }).getByRole("button", { name: "Project" }).click();
  const project = page.locator("main.page");
  await project.getByRole("heading", { name: "Repos" }).waitFor();
  await project.getByRole("combobox", { name: "Agent for this project" }).waitFor();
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
  await page.locator("body").press("Escape");
  await icons.waitFor();
  await page.keyboard.press("Control+1");
  await page.locator("wizard-lead").waitFor();
  const bottom = await taskbar.evaluate((bar) => innerHeight - bar.getBoundingClientRect().bottom);
  assert.ok(bottom < 2);
});

test("the Terminal tab replays the commands the agent ran, with their output", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "demo", exact: true }).click();
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: run tests");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.locator("wizard-lead").evaluate((lead: HTMLElement) => (lead.style.maxWidth = "320px"));
  const button = (await page.locator("wizard-lead .composer .button").last().boundingBox())!;
  const body = (await page.locator("wizard-lead .window__body").boundingBox())!;
  assert.ok(button.x + button.width <= body.x + body.width);
  await page.locator("wizard-lead").evaluate((lead: HTMLElement) => (lead.style.maxWidth = ""));
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /run tests/ }).click();
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByText("Done: run tests").waitFor();
  await pane.getByText("✓ 1 step · last: Running tests").waitFor();
  await pane.getByRole("tab", { name: "Terminal" }).click();
  await pane.getByText("$ npm test").waitFor();
  await pane.getByText("# pass 3").waitFor();
  await pane.getByRole("button", { name: "Minimize thread" }).click();
  await page.getByText("Pick a thread to see its work", { exact: false }).waitFor();
  assert.equal(await page.locator(".desktop--thread").count(), 0);
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /run tests/ }).click();
  await pane.getByRole("button", { name: "Minimize thread" }).waitFor();
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /run tests/ }).click();
  await page.getByText("Pick a thread to see its work", { exact: false }).waitFor();
});

test("a quiet agent gets a note at half the timeout, then a timeout that stops its turn", async () => {
  const { page } = wizard;
  await page.getByRole("textbox", { name: "Message the lead" }).fill("hang");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText(/no reply for 3 s/).waitFor();
  await page.getByText("No answer from the agent in 6 seconds", { exact: false }).waitFor();
});
