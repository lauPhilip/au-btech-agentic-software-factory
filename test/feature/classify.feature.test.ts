// Feature test for the Classify station: the real Wizard runs the lead on a fake agent, with a fake `gh` first on PATH. "Classify new
// issues" sends the lead the station prompt; then the test calls the lead's own Wizard MCP server, as the lead would, to list and
// classify issues. The fake gh gets only allowed labels and the comment, and the Wizard log has issue.classified. Linux and macOS only.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

const ISSUES = [{ number: 7, title: "Export breaks on Safari", body: "Steps: ...", labels: [] }, { number: 8, title: "Old", body: "", labels: [{ name: "factory" }] }];

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(home, "issues.json"), JSON.stringify(ISSUES));
  const gh = `#!/bin/sh\necho "$*" >> "${join(home, "gh.log")}"\ncase "$1 $2" in\n  "issue list") cat "${join(home, "issues.json")}" ;;\n  "auth status") echo "Logged in to github.com account tester" ;;\nesac\nexit 0\n`;
  writeFileSync(join(bin, "gh"), gh);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}], env: { FAKE_MCP_OUT: ${JSON.stringify(join(home, "mcp.json"))} } }\nevent_log: local\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH}` });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("Classify new issues asks the lead, and the lead's tools label issues through gh", { skip: process.platform === "win32" }, async () => {
  assert.ok(await wizard.click("Start lead for factory"));
  const ready = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Classify new issues" && !b.disabled)`;
  for (let i = 0; i < 80 && !(await wizard.eval<boolean>(ready)); i++) await new Promise((r) => setTimeout(r, 250));
  assert.ok(await wizard.click("Classify new issues"));
  await wizard.waitFor(/Done: Then tell me what you classified, in a short list\./);

  for (let i = 0; i < 40 && !existsSync(join(home, "mcp.json")); i++) await new Promise((r) => setTimeout(r, 250));
  const servers = JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")) as { name: string; command: string; args: string[]; env: { name: string; value: string }[] }[];
  const server = servers.find((s) => s.name === "wizard");
  assert.ok(server);
  const env = { ...process.env, ...Object.fromEntries(server.env.map((e) => [e.name, e.value])) } as Record<string, string>;
  const client = new Client({ name: "test-lead", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: server.command, args: server.args, env }));
  try {
    const text = async (name: string, args: Record<string, unknown> = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text;
    const listed = JSON.parse(await text("list_new_issues"));
    assert.deepEqual(listed.issues.map((i: { number: number }) => i.number), [7]);
    assert.match(await text("classify_issue", { issue: 7, verdict: "needs-info", labels: ["bug"], zones: ["wizard"], reason: "Which Safari version?" }), /issue #7: needs-info, labels bug, needs-info/);
    assert.match(await text("classify_issue", { issue: 7, verdict: "ready", labels: ["urgent"], reason: "x" }), /not in factory\/wizard.yaml classify.labels/);
  } finally {
    await client.close();
  }
  const gh = readFileSync(join(home, "gh.log"), "utf8");
  assert.match(gh, /issue edit 7 --add-label bug,needs-info/);
  assert.match(gh, /issue comment 7 --body Needs more info: Which Safari version\?/);
  assert.doesNotMatch(gh, /urgent/);
  const log = readFileSync(join(repo, ".factory/wizard/classify.jsonl"), "utf8");
  assert.match(log, /"type":"issue.classified"/);
});
