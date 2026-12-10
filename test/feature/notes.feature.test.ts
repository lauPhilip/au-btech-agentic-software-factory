// Feature test for research notes: the real Wizard runs with the local event log on. The header says so, and Add note writes a note.added
// event to the log that a researcher can line up with their field notes later. Runs the real app with the fake agent; see test/feature/wizard.ts.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard();
});

after(async () => {
  await wizard?.close();
});

test("the header shows the log mode, and Add note writes a note.added event", async () => {
  const { page, repo } = wizard;
  await page.getByText("Log: on this computer").waitFor();
  await page.getByRole("button", { name: "Add note" }).click();
  await page.getByRole("textbox", { name: "Note for the log" }).fill("we argued about this approval");
  await page.getByRole("button", { name: "Save note" }).click();
  await page.getByText("1 note saved").waitFor();
  const file = join(repo, ".factory/wizard/notes.jsonl");
  for (let i = 0; i < 40 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
  const note = JSON.parse(readFileSync(file, "utf8").trim().split("\n").at(-1) ?? "{}");
  assert.deepEqual([note.type, note.actor, note.data.text], ["note.added", "human", "we argued about this approval"]);
});
