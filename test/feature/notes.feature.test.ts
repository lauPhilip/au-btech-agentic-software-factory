// Feature test for research notes: the real Wizard runs with the local event log on. The Settings page says so, shows the config line and
// the export command in code blocks whose Copy button fills the clipboard, the keys as key caps beside plain UI text, and Add note writes a note.added
// event to the log that a researcher can line up with their field notes later. Runs the real app with the fake agent; see test/feature/wizard.ts.
// With event_log off nothing is written and there is no Add note. In research mode, after consent, every event carries the participant code.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openPage, openWizard, tellLead, wizardYaml, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard();
});

after(async () => {
  await wizard?.close();
});

test("Settings shows the log mode, not the header, and Add note writes a note.added event", async () => {
  const { page, repo } = wizard;
  await openPage(page, "Settings");
  await page.locator("main.page").getByText("On this computer only.", { exact: false }).waitFor();
  assert.equal(
    await page
      .locator(".appbar")
      .getByText(/Log:|Add note/)
      .count(),
    0,
  );
  const settings = page.locator("main.page");
  assert.equal(await settings.getByLabel("event log setting", { exact: true }).textContent(), "event_log: local");
  await settings.getByRole("button", { name: "Copy export command" }).click();
  await settings.getByRole("button", { name: "Copy export command" }).getByText("Copied").waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "npm run factory -- export-events");
  const keys = settings.locator(".keytable");
  assert.deepEqual(await keys.locator("tr").first().locator("kbd").allTextContents(), ["Ctrl", "1", "Ctrl", "9"]);
  const font = (css: string) =>
    keys
      .locator(css)
      .first()
      .evaluate((e) => getComputedStyle(e).fontFamily);
  assert.match(await font("td"), /^"?Factory Digits"?, "?Pixelify/);
  assert.ok(await page.evaluate(() => document.fonts.load("15px 'Factory Digits'", "5").then((faces) => faces.length > 0)));
  assert.match(await font("kbd"), /VT323/);
  await page.getByRole("textbox", { name: "Note for the log" }).fill("we argued about this approval");
  await page.getByRole("button", { name: "Add note" }).click();
  await page.getByText("1 note saved to the log.").waitFor();
  const file = join(repo, ".factory/wizard/notes.jsonl");
  for (let i = 0; i < 40 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
  const note = JSON.parse(readFileSync(file, "utf8").trim().split("\n").at(-1) ?? "{}");
  assert.deepEqual([note.type, note.actor, note.data.text], ["note.added", "human", "we argued about this approval"]);
});

const events = (repo: string) => {
  const dir = join(repo, ".factory/wizard");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) =>
      readFileSync(join(dir, f), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l)),
    );
};

test("with event_log off Settings says so, there is no Add note, and the lead's chat writes no log", async () => {
  const off = await openWizard({ files: { "factory/wizard.yaml": wizardYaml().replace("event_log: local", "event_log: off") } });
  try {
    await openPage(off.page, "Settings");
    await off.page.locator("main.page").getByText("Off. The Wizard keeps no log", { exact: false }).waitFor();
    assert.equal(await off.page.getByRole("button", { name: "Add note" }).count(), 0);
    await off.page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Workbench" }).click();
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
    await openPage(study.page, "Settings");
    await study.page.getByText("as participant P07", { exact: false }).waitFor();
    await study.page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Workbench" }).click();
    await tellLead(study.page, "hello");
    await study.page.getByText("Done: hello").waitFor();
    for (let i = 0; i < 40 && events(study.repo).length === 0; i++) await new Promise((r) => setTimeout(r, 250));
    const all = events(study.repo);
    assert.ok(
      all.some((e) => e.type === "lead.prompt"),
      JSON.stringify(all.map((e) => e.type)),
    );
    assert.deepEqual([...new Set(all.map((e) => e.on_behalf_of))], ["P07"]);
  } finally {
    await study.close();
  }
});
