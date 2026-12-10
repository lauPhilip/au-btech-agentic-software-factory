// Feature tests for the window and thread tools that had none: the header shows the project and repo, the Projects button collapses the
// column and the choice survives a reload, the Terminal tab replays a command the agent ran, and a quiet agent gets a note, then a timeout.
import { after, before, test } from "node:test";
import { openWizard, wizardYaml, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": `${wizardYaml()}agent_timeout_minutes: 2\n` } });
});

after(async () => {
  await wizard?.close();
});

test("the header shows the project and repo, and Projects collapses the column across a reload", async () => {
  const { page, repo } = wizard;
  await page.getByRole("button", { name: "demo", exact: true }).click();
  await page.getByText(`demo · ${repo}`).waitFor();
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Projects" }).click();
  await page.getByRole("button", { name: "Show projects" }).waitFor();
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Reload" }).click();
  await page.getByRole("button", { name: "Show projects" }).waitFor();
  await page.getByRole("button", { name: "Show projects" }).click();
  await page.getByRole("button", { name: "Hide projects" }).waitFor();
});

test("the Terminal tab replays the commands the agent ran, with their output", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "demo", exact: true }).click();
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: run tests");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /run tests/ }).click();
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByText("Done: run tests").waitFor();
  await pane.getByRole("tab", { name: "Terminal" }).click();
  await pane.getByText("$ npm test").waitFor();
  await pane.getByText("# pass 3").waitFor();
});

test("a quiet agent gets a note after a minute, then a timeout after two that stops its turn", { timeout: 300_000 }, async () => {
  const { page } = wizard;
  await page.getByRole("textbox", { name: "Message the lead" }).fill("hang");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText(/no reply for 1 min/).waitFor({ timeout: 100_000 });
  await page.getByText("No answer from the agent in 2 minutes", { exact: false }).waitFor({ timeout: 120_000 });
});
