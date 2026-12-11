// Feature test for the Classify station: the real Wizard runs the lead on the fake agent, with a fake `gh` first on PATH. "Classify new
// issues" sends the lead the station prompt; then the lead calls its Wizard tools to list and classify issues. The fake gh gets only
// allowed labels and the comment, an issue with no done-when criteria cannot be ready, and the Wizard log has issue.classified. "Grill an issue" sends the grill prompt,
// and a kill verdict labels the issue killed and closes it as not planned. Linux and macOS only (sh script).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { openWizard, type Wizard } from "./wizard.ts";

const ISSUES = [{ number: 7, title: "Export breaks on Safari", body: "Steps: ...", labels: [] }, { number: 8, title: "Old", body: "", labels: [{ name: "factory" }] }];
const unix = process.platform !== "win32";
let wizard: Wizard;
let bin: string;
let path: string | undefined;

before(async () => {
  if (!unix) return;
  bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
  mkdirSync(join(bin, "bin"));
  writeFileSync(join(bin, "issues.json"), JSON.stringify(ISSUES));
  const gh = `#!/bin/sh\necho "$*" >> "${join(bin, "gh.log")}"\ncase "$1 $2" in\n  "issue list") cat "${join(bin, "issues.json")}" ;;\n  "auth status") echo "Logged in to github.com account tester" ;;\nesac\nexit 0\n`;
  writeFileSync(join(bin, "bin/gh"), gh);
  chmodSync(join(bin, "bin/gh"), 0o755);
  path = process.env.PATH;
  process.env.PATH = `${join(bin, "bin")}${delimiter}${path}`;
  wizard = await openWizard();
  await wizard.page.getByRole("button", { name: "demo", exact: true }).click();
});

after(async () => {
  await wizard?.close();
  if (path !== undefined) process.env.PATH = path;
  if (bin) rmSync(bin, { recursive: true, force: true });
});

test("Classify new issues asks the lead, and the lead's tools label issues through gh", { skip: !unix }, async () => {
  const { page, repo } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  const classify = page.getByRole("button", { name: "Classify new issues" });
  await classify.click();
  await page.getByText("Done: Then tell me what you classified, in a short list.").waitFor();
  const tell = async (text: string) => {
    await page.getByRole("textbox", { name: "Message the lead" }).fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };
  await tell("call tool: list_new_issues {}");
  const listed = await page.getByText(/Tool: \{"issues"/).textContent();
  assert.match(listed ?? "", /"number":7/);
  assert.doesNotMatch(listed ?? "", /"number":8/);
  await tell('call tool: classify_issue {"issue":7,"verdict":"needs-info","labels":["bug"],"zones":["wizard"],"reason":"Which Safari version?"}');
  await page.getByText("Tool: issue #7: needs-info, labels bug, needs-info").waitFor();
  await tell('call tool: classify_issue {"issue":7,"verdict":"ready","labels":["urgent"],"reason":"x"}');
  await page.getByText(/not in factory\/wizard\.yaml classify\.labels: urgent/).waitFor();
  await tell('call tool: classify_issue {"issue":7,"verdict":"ready","labels":["bug"],"reason":"Clear."}');
  await page.getByText(/issue #7 has no "Done when" criteria, so it cannot be ready/).waitFor();
  const gh = readFileSync(join(bin, "gh.log"), "utf8");
  assert.match(gh, /issue edit 7 --add-label bug,needs-info/);
  assert.match(gh, /issue comment 7 --body Needs more info: Which Safari version\?/);
  assert.doesNotMatch(gh, /urgent/);
  assert.match(readFileSync(join(repo, ".factory/wizard/classify.jsonl"), "utf8"), /"type":"issue.classified"/);

  await page.getByRole("button", { name: "Grill an issue" }).click();
  await page.getByText("Done: and the result as the reason. Kill only when it fits no goal or meets a kill criterion. Then tell me the verdict in one line.").waitFor();
  await tell('call tool: grill_issue {"issue":7,"verdict":"kill","reason":"Serves no goal in the intent."}');
  await page.getByText("Tool: issue #7: kill, labelled killed and closed as not planned").waitFor();
  const after = readFileSync(join(bin, "gh.log"), "utf8");
  assert.match(after, /issue comment 7 --body Grill: kill: Serves no goal in the intent\./);
  assert.match(after, /issue edit 7 --add-label killed/);
  assert.match(after, /issue close 7 --reason not planned/);
  assert.match(readFileSync(join(repo, ".factory/wizard/classify.jsonl"), "utf8"), /"type":"intent.grilled"/);
});
