// Feature test for research notes: the real Wizard runs with the local event log on. The header says so, and Add note writes a note.added
// event to the log that a researcher can line up with their field notes later. Runs the real app with the fake agent; see test/feature/wizard.ts.
// With event_log off nothing is written and there is no Add note. In research mode, after consent, every event carries the participant code.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, tellLead, wizardYaml, type Wizard } from "./wizard.ts";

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

const events = (repo: string) => {
  const dir = join(repo, ".factory/wizard");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => readFileSync(join(dir, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
};

test("with event_log off the header says so, there is no Add note, and the lead's chat writes no log", async () => {
  const off = await openWizard({ files: { "factory/wizard.yaml": wizardYaml().replace("event_log: local", "event_log: off") } });
  try {
    await off.page.getByText("Log: off").waitFor();
    assert.equal(await off.page.getByRole("button", { name: "Add note" }).count(), 0);
    await tellLead(off.page, "hello");
    await off.page.getByText("Done: hello").waitFor();
    assert.deepEqual(events(off.repo), []);
  } finally {
    await off.close();
  }
});

test("in research mode with consent every event carries the participant code", async () => {
  const research = { participant: "P07", study: "Brownfield study" };
  const files = {
    "factory/wizard.yaml": `${wizardYaml().replace("event_log: local", "event_log: research")}research: ${JSON.stringify(research)}\n`,
    ".factory/wizard/consent.json": `${JSON.stringify(research)}\n`,
  };
  const study = await openWizard({ files });
  try {
    await study.page.getByText("Log: research (P07)").waitFor();
    await tellLead(study.page, "hello");
    await study.page.getByText("Done: hello").waitFor();
    for (let i = 0; i < 40 && events(study.repo).length === 0; i++) await new Promise((r) => setTimeout(r, 250));
    const all = events(study.repo);
    assert.ok(all.some((e) => e.type === "lead.prompt"), JSON.stringify(all.map((e) => e.type)));
    assert.deepEqual([...new Set(all.map((e) => e.on_behalf_of))], ["P07"]);
  } finally {
    await study.close();
  }
});
