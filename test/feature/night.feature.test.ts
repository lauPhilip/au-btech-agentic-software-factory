// Feature test for the night shift: the real Wizard opens a repo with night_shift on for the whole day, a fake `gh` that lists two ready
// issues, and a Classify log that puts one in an auto zone and one in a manual zone. Only the first starts as a thread; its permission
// question is parked, not shown to a person, and when it finishes the Wizard runs all checks and starts Verify. The Triggers page shows
// the Night trigger, the trust stages and a morning report with the thread, its parked question and the skipped issue. The Today window
// on the Desktop says the trigger is on. Linux and macOS only.
// A new file because no feature test covers the night shift.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { openPage, openWizard, pickProject, wizardYaml, type Wizard } from "./wizard.ts";

const unix = process.platform !== "win32";
const ISSUES = [
  { number: 11, title: "Fix the docs typo", labels: [{ name: "factory" }] },
  { number: 12, title: "Change billing", labels: [{ name: "factory" }] },
];
const ZONES =
  'version: 1\ndefault_mode: manual\nzones:\n  - { name: docs, paths: ["**/*.md"], mode: auto, owner: "@ada", gates: [ci] }\n  - { name: billing, paths: ["billing/**"], mode: manual, owner: "@ada", gates: [ci] }\n';
const line = (issue: number, zones: string[]) =>
  JSON.stringify({
    schema: 1,
    at: new Date().toISOString(),
    session: "classify",
    type: "issue.classified",
    actor: "agent",
    data: { issue, verdict: "ready", zones },
  });
const CONFIG = `checks:\n  - { name: lint, run: ${JSON.stringify(`"${process.execPath}" -e ""`)} }\nnight_shift:\n  enabled: true\n  start: "00:00"\n  end: "23:59"\n`;
let wizard: Wizard;
let bin: string;
let path: string | undefined;

before(async () => {
  if (!unix) return;
  bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
  mkdirSync(join(bin, "bin"));
  writeFileSync(join(bin, "issues.json"), JSON.stringify(ISSUES));
  writeFileSync(
    join(bin, "bin/gh"),
    `#!/bin/sh\ncase "$1 $2" in\n  "issue list") cat "${join(bin, "issues.json")}" ;;\n  "pr list") echo "[]" ;;\nesac\nexit 0\n`,
  );
  chmodSync(join(bin, "bin/gh"), 0o755);
  path = process.env.PATH;
  process.env.PATH = `${join(bin, "bin")}${delimiter}${path}`;
  const files = {
    "factory/wizard.yaml": wizardYaml({ claude: { FAKE_ASK: "yes" } }) + CONFIG,
    "factory/autonomy.yaml": ZONES,
    ".factory/wizard/classify.jsonl": `${line(11, ["docs"])}\n${line(12, ["billing"])}\n`,
  };
  wizard = await openWizard({ files });
});

after(async () => {
  await wizard?.close();
  if (path !== undefined) process.env.PATH = path;
  if (bin) rmSync(bin, { recursive: true, force: true });
});

function events(type: string): { session: string; data: Record<string, unknown> }[] {
  const dir = join(wizard.repo, ".factory/wizard");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) =>
      readFileSync(join(dir, f), "utf8")
        .split("\n")
        .filter((l) => l.includes(`"type":"${type}"`))
        .map((l) => JSON.parse(l)),
    );
}

async function until(type: string): Promise<{ session: string; data: Record<string, unknown> }[]> {
  for (let i = 0; i < 240 && events(type).length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  return events(type);
}

test("the night shift starts only safe ready issues, parks questions, then checks and verifies", { skip: !unix }, async () => {
  const [started] = await until("night.started");
  assert.deepEqual(started.data.issues, [11]);
  assert.deepEqual(started.data.skipped, [{ issue: 12, reason: "zone billing is manual, not auto" }]);
  await wizard.page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /^Work on issue #11: Fix the docs typo/ })
    .waitFor();
  const [parked] = await until("permission.parked");
  assert.equal(parked.data.title, "Run npm test");
  const answer = events("permission.answer").find((e) => e.session === parked.session)!;
  assert.deepEqual([answer.data.optionId, answer.data.by], [null, "night shift"]);
  const [verify] = await until("verify.started");
  assert.equal(verify.session, parked.session);
  assert.ok(events("checks").some((e) => e.session === parked.session && e.data.scope === "full" && e.data.ok === true));
});

test("the Triggers page shows the Night trigger, trust stages and the morning report", { skip: !unix }, async () => {
  const { page } = wizard;
  await pickProject(page);
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  await page.getByText(/Triggers: 1 on, \d+ issue\(s\) today/).waitFor();
  await openPage(page, "Triggers");
  await page.getByRole("table", { name: "Triggers" }).getByRole("row", { name: /Night/ }).getByText("00:00–23:59").waitFor();
  await page.getByRole("button", { name: "Turn off Night" }).waitFor();
  await page
    .getByRole("table", { name: "Trust stages" })
    .getByRole("row", { name: /billing/ })
    .waitFor();
  await page.getByText("Morning report").waitFor();
  const row = page.getByRole("table", { name: "Night threads" }).getByRole("row", { name: /#11/ });
  await row.getByText("Run npm test").waitFor();
  await row.getByText(/✓ pass at [0-9a-f]{7}/).waitFor();
  await page.getByRole("list", { name: "Skipped issues" }).getByText("#12: zone billing is manual, not auto").waitFor();
});
