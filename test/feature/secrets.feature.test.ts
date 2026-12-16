// Feature test for the secret scan in the Wizard: the fake agent commits a GitHub token in a thread, the `secrets` check from wizard.yaml
// runs the real `factory secrets {base}..HEAD` (secretlint through npx) in the thread's worktree, and the Diff and checks tab shows it
// failing with the commit, file and line, the masked token, and what to do. Runs the real app with the fake agent.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { openWizard, pickProject, wizardYaml, type Wizard } from "./wizard.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const factory = [process.execPath, join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "src/cli.ts")].map((p) => `"${p}"`).join(" ");
const CHECKS = ["checks:", `  - { name: secrets, run: ${JSON.stringify(`${factory} secrets {base}..HEAD`)} }`, "repair_tries: 0", ""].join("\n");
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": wizardYaml() + CHECKS } });
  await pickProject(wizard.page);
});

after(async () => {
  await wizard?.close();
});

test("a token an agent commits fails the secrets check in the thread", { timeout: 240_000 }, async () => {
  const { page } = wizard;
  const pane = page.getByRole("region", { name: "Thread" });
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: add a config");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Thread: started.").waitFor();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /add a config/ })
    .click();
  await pane.getByText("Done: add a config").first().waitFor();
  await pane.getByRole("tab", { name: "Diff and checks" }).click();
  const checks = pane.getByRole("list", { name: "Checks" });
  await checks.getByText("✗ secrets").waitFor({ timeout: 180_000 });
  await checks.getByText(/\[secret\] src\/config\.ts:1 found GitHub Token/).waitFor();
  await checks.getByText(/Rotate each key now/).waitFor();
  assert.equal(await checks.getByText(/wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx/).count(), 0, "the token is masked");
});
