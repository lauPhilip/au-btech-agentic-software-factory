// Feature tests for picking and signing in to agents: the real Wizard runs on a fresh test repo with two fake ACP agents, one signed in
// and one not. The tests click through the Agents tab, the Project agent dropdown and the lead chat, and check what lands on disk. The setup bar lists what the test repo is missing.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ agents: { claude: { FAKE_SIGNED_IN: "yes" }, beta: { FAKE_SIGNED_IN: "no" } } });
  await wizard.page.getByRole("button", { name: "demo", exact: true }).click();
});

after(async () => {
  await wizard?.close();
});

test("the Agents tab shows who is signed in and offers the agent's sign-in", async () => {
  const { page } = wizard;
  await page.getByRole("tab", { name: "Agents" }).click();
  await page.getByText("Signed in as test@example.com").first().waitFor();
  await page.getByText("Not signed in").first().waitFor();
  await page.getByText("Log in with Fake").first().waitFor();
});

test("picking an agent in the Project tab writes it to project.yaml, and only ready agents can be picked", async () => {
  const { page, repo } = wizard;
  await page.getByRole("tab", { name: "Project" }).click();
  const select = page.getByRole("combobox", { name: "Agent for this project" });
  await select.waitFor();
  const disabled = await select.locator("option:disabled").evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value));
  assert.deepEqual(disabled, ["beta"]);
  await select.selectOption("claude");
  const file = join(repo, "factory/projects/demo/project.yaml");
  for (let i = 0; i < 40 && !readFileSync(file, "utf8").includes("agent: claude"); i++) await new Promise((r) => setTimeout(r, 250));
  assert.match(readFileSync(file, "utf8"), /^agent: claude$/m);
});

test("the lead runs on the project's agent and shows its answer", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByText(/Lead · /).waitFor();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("say hello");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Done: say hello").waitFor();
});

test("the setup bar says the repo needs npm ci, and Check again clears it once it is done", async () => {
  const { page, repo } = wizard;
  await page.getByText("Missing on this computer").waitFor();
  await page.getByText(/Repo packages: Run npm ci in the repo once/).waitFor();
  mkdirSync(join(repo, "node_modules", "tsx"), { recursive: true });
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByText(/Repo packages/).first().waitFor({ state: "detached" });
});
