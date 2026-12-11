// Feature test for the stop switch: the real Wizard shows Stop all in the header. Pressing it shows why the factory is stopped and logs
// factory.stopped; Resume lifts it. A factory/STOP file in the repo stops the Wizard on start, Resume is refused while it is there,
// and deleting it lifts the stop on the next check. Runs the real app with the fake agent; see test/feature/wizard.ts.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ files: { "factory/STOP": "Incident 42, hold all agents\n" } });
});

after(async () => {
  await wizard?.close();
});

test("a factory/STOP file stops the Wizard until it is deleted, and Stop all and Resume work from the header", async () => {
  const { page, repo } = wizard;
  await page.getByText("Factory stopped: factory/STOP is in the repo: Incident 42, hold all agents. Delete it to go on.").waitFor();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByText(/Not resumed: factory\/STOP is in the repo/).waitFor();
  rmSync(join(repo, "factory/STOP"));
  await page.getByRole("button", { name: "Stop all" }).waitFor({ timeout: 40_000 });

  await page.getByRole("button", { name: "Stop all" }).click();
  await page.getByText("Factory stopped: a person pressed Stop all. Press Resume to go on.").waitFor();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Stop all" }).waitFor();
  const log = readFileSync(join(repo, ".factory/wizard/wizard.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const brake = log.filter((e) => e.type.startsWith("factory.")).map((e) => [e.type, e.actor]);
  assert.deepEqual(brake, [["factory.stopped", "config"], ["factory.resumed", "human"], ["factory.stopped", "human"], ["factory.resumed", "human"]]);
});
