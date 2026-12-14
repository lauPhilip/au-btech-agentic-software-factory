// Feature test for accessibility: runs axe-core inside the real Wizard window on the start screen, a project with the lead chat, a
// thread's Diff and checks, the Desktop and every page on it (OK closes the error box first, which on Windows can cover an icon), and fails on any moderate or worse violation through the same a11yViolations that `factory a11y` uses.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { a11yViolations } from "../../src/a11y.ts";
import { openPage, openWizard, pickProject, type Wizard } from "./wizard.ts";

const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto" });
});

after(async () => {
  await wizard?.close();
});

async function axe(view: string): Promise<string[]> {
  await wizard.page.evaluate(AXE);
  const result = await wizard.page.evaluate(async () => (window as unknown as { axe: { run: (d: Document, o: object) => Promise<object> } }).axe.run(document, { resultTypes: ["violations"] }));
  return a11yViolations({ ...(result as object), url: view }, "moderate").map((v) => `${v.sha} [${v.rule}] ${v.detail}`);
}

test("the start screen, a project with its lead, and a thread's checks have no serious accessibility problems", async () => {
  const { page } = wizard;
  assert.deepEqual(await axe("start"), []);
  await pickProject(page);
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: look around");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Thread: started.").waitFor();
  assert.deepEqual(await axe("project"), []);
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /look around/ }).click();
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByText("Done: look around").first().waitFor();
  await pane.getByRole("tab", { name: "Diff and checks" }).click();
  await pane.getByRole("list", { name: "Checks" }).waitFor();
  await page.waitForTimeout(1500);
  assert.deepEqual(await axe("thread"), []);
});

test("the Desktop and every page on it have no moderate or worse accessibility problems", async () => {
  const { page } = wizard;
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  assert.deepEqual(await axe("desktop"), []);
  const names = (await page.getByRole("group", { name: "Pages" }).getByRole("button").allTextContents()).map((n) => n.trim()).filter((n) => n !== "Workbench");
  assert.ok(names.length >= 8, names.join(", "));
  for (const name of names) {
    const bomb = page.getByRole("alert", { name: "Thread stopped" });
    if (await bomb.isVisible()) await bomb.getByRole("button", { name: "OK" }).click();
    await openPage(page, name);
    await page.waitForTimeout(500);
    assert.deepEqual(await axe(name), [], name);
  }
});
