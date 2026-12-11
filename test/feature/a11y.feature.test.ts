// Feature test for accessibility: runs axe-core inside the real Wizard window on the start screen, a project with the lead chat, and a
// thread's Diff and checks, and fails on any serious or critical violation through the same a11yViolations that `factory a11y` uses.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { a11yViolations } from "../../src/a11y.ts";
import { openWizard, type Wizard } from "./wizard.ts";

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
  return a11yViolations({ ...(result as object), url: view }).map((v) => `${v.sha} [${v.rule}] ${v.detail}`);
}

test("the start screen, a project with its lead, and a thread's checks have no serious accessibility problems", async () => {
  const { page } = wizard;
  assert.deepEqual(await axe("start"), []);
  await page.getByRole("button", { name: "demo", exact: true }).click();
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
