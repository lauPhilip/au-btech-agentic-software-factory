// Feature tests for picking and signing in to agents: the real Wizard runs on a fresh test repo with four fake ACP agents: one signed in,
// one not, one local, and one signed in with the slim prompt for small models, which the lead runs on. The tests click through the Agent box on the Project page (the Settings page lists every agent too) and the lead chat (with its folded steps and Markdown), and check what lands on disk: an API key goes to the OS secure store and is read back from disk after a reload, or, with no secure store, is not saved at all. The setup bar lists what the test repo is missing. The page has a main heading, a keyboard-reachable transcript, readable inactive titles and the pixel font. New project on the Project page fills in the GitHub repo from origin, writes a project and selects it.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { remove, Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

function find(dir: string, name: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.name === name && entry.isFile()) return path;
    const found = entry.isDirectory() ? find(path, name) : undefined;
    if (found) return found;
  }
  return undefined;
}

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  appendFileSync(join(repo, "factory/autonomy.yaml"), `\n  - { name: vault, paths: ["vault"], closed: true, owner: "@x", gates: [] }\n`);
  const agent = (signedIn: string, extra = "", more = "") =>
    `{ command: node, args: [${JSON.stringify(fake)}]${more}, env: { FAKE_SIGNED_IN: "${signedIn}"${extra} } }`;
  const local = agent("yes", `, ANTHROPIC_BASE_URL: "http://localhost:11434"`, ", model_env: ANTHROPIC_MODEL").replace("{ command", "{ local: true, command");
  writeFileSync(
    join(repo, "factory/wizard.yaml"),
    `agent: claude\nagents:\n  claude: ${agent("yes")}\n  beta: ${agent("no", "", ", key_env: BETA_API_KEY")}\n  local: ${local}\n  small: ${agent("yes", "", ", prompt: slim")}\nevent_log: off\n`,
  );
  writeFileSync(join(repo, "package.json"), '{ "name": "demo", "private": true }\n');
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/demo.git"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  remove(repo, home);
});

test("the Desktop's Today window shows the first-run steps, ticked from what is already done, and a step opens its page", async () => {
  assert.ok(await wizard.click("Desktop"));
  await wizard.waitFor(/Get started/);
  const ticks = await wizard.eval<string[]>(
    `(async () => { for (let i = 0; i < 40; i++) { const s = [...document.querySelectorAll(".welcome__steps li")].map((l) => l.className); if (s[1] === "ok") return s; await new Promise((r) => setTimeout(r, 250)); } return [...document.querySelectorAll(".welcome__steps li")].map((l) => l.className); })()`,
  );
  assert.deepEqual(ticks, ["ok", "ok", "", ""]);
  await wizard.eval(`document.querySelector(".welcome__steps li:nth-child(2) button").click()`);
  await wizard.waitFor(/Each project picks its agent on the Project page/);
  assert.ok(await wizard.click("Desktop"));
});

test("the Project page's Agent dropdown shows each agent's state, any agent can be picked, and only the picked agent's setup shows", async () => {
  assert.ok(await wizard.openPage("Project"));
  const select = 'select[aria-label="Agent for this project"]';
  const options = `[...document.querySelectorAll('${select} option')].map((o) => o.textContent.trim())`;
  for (let i = 0; i < 80 && (await wizard.eval<string[]>(options)).some((o) => /checking/.test(o)); i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(await wizard.eval<string[]>(options), [
    "claude (default) · signed in",
    "beta · not signed in",
    "local · no model server",
    "small · signed in",
  ]);
  assert.equal(await wizard.eval<number>(`document.querySelectorAll('${select} option:disabled').length`), 0);
  const box = `[...document.querySelector(".agent").children].filter((c) => c.tagName !== "SELECT").map((c) => c.innerText).join("\\n")`;
  const file = join(repo, "factory/projects/factory/project.yaml");
  const picked = async (name: string) => {
    assert.ok(await wizard.choose(select, name));
    for (let i = 0; i < 40 && !readFileSync(file, "utf8").includes(`agent: ${name}`); i++) await new Promise((r) => setTimeout(r, 250));
    assert.match(readFileSync(file, "utf8"), new RegExp(`^agent: ${name}$`, "m"));
    for (let i = 0; i < 40 && !(await wizard.eval<string>(`document.querySelector('${select}').value`)).includes(name); i++)
      await new Promise((r) => setTimeout(r, 250));
    return wizard.eval<string>(box);
  };

  const beta = await picked("beta");
  assert.match(beta, /Not signed in\.[\s\S]*Log in with Fake[\s\S]*Use an API key instead/);
  assert.doesNotMatch(beta, /Model/);
  const start = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Start lead for factory")?.disabled`;
  assert.ok(await wizard.openPage("Workbench"));
  assert.equal(await wizard.eval<boolean>(start), true);
  assert.match(await wizard.text(), /Set up beta on the Project page first\./);
  assert.ok(await wizard.openPage("Project"));
  const local = await picked("local");
  assert.match(local, /No model server found[\s\S]*Model/);
  assert.doesNotMatch(local, /Log in with Fake|API key/);
  const claude = await picked("claude");
  assert.match(claude, /Signed in as test@example.com/);
  assert.doesNotMatch(claude, /Log in with Fake|beta|LOCAL/);
  assert.ok(await wizard.openPage("Workbench"));
  assert.equal(await wizard.eval<boolean>(start), false);
  assert.ok(await wizard.openPage("Project"));
  assert.match(readFileSync(file, "utf8"), /^# Factory Wizard project/);
});

test("an API key typed in the Agent box is kept in the OS secure store, never as plain text, and is still there after a reload", async () => {
  const select = 'select[aria-label="Agent for this project"]';
  assert.ok(await wizard.choose(select, "beta"));
  await wizard.waitFor(/Use an API key instead/);
  await wizard.eval(
    `(() => { document.querySelector(".agent__key").open = true; const i = document.querySelector(".agent__key input"); i.value = "sk-test-secret-123"; i.dispatchEvent(new Event("change")); })()`,
  );
  const text = await wizard.waitFor(/API key saved|no secure store for keys/);
  const file = find(home, "agents.json");
  assert.ok(!file || !readFileSync(file, "utf8").includes("sk-test-secret-123"), "the key is never written as plain text");
  if (/no secure store/.test(text)) {
    assert.ok(!file || !/"beta"/.test(readFileSync(file, "utf8")), "without a secure store the key is not saved");
  } else {
    assert.match(readFileSync(file!, "utf8"), /"beta"/);
    assert.ok(await wizard.click("Reload"));
    await new Promise((r) => setTimeout(r, 1000));
    await wizard.waitFor(/API key saved/);
  }
  assert.ok(await wizard.choose(select, "claude"));
  await wizard.waitFor(/Signed in as test@example.com/);
});

test("the lead runs on the project's agent, here a slim one with only the thread tools, and shows its answer", async () => {
  assert.ok(await wizard.openPage("Project"));
  assert.ok(await wizard.choose('select[aria-label="Agent for this project"]', "small"));
  const file = join(repo, "factory/projects/factory/project.yaml");
  for (let i = 0; i < 40 && !readFileSync(file, "utf8").includes("agent: small"); i++) await new Promise((r) => setTimeout(r, 250));
  assert.ok(await wizard.openPage("Workbench"));
  assert.ok(await wizard.click("Start lead for factory"));
  await wizard.waitFor(/Lead · /);
  const ready = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Send" && !b.disabled)`;
  for (let i = 0; i < 80 && !(await wizard.eval<boolean>(ready)); i++) await new Promise((r) => setTimeout(r, 250));
  await wizard.eval(
    `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = "say hello, which settings and proxy?"; t.dispatchEvent(new Event("input")); })()`,
  );
  assert.ok(await wizard.click("Send"));
  await wizard.waitFor(
    /Done: say hello, which settings and proxy\? \(settings user rule slim tools=none thinking=disabled .*Read\(vault\) Edit\(vault\)\) \(proxy on\)/,
  );
});

test("the agent's steps fold into one line that opens to show each step", async () => {
  const send = `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = "show your steps"; t.dispatchEvent(new Event("input")); })()`;
  const ready = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Send" && !b.disabled)`;
  for (let i = 0; i < 80 && !(await wizard.eval<boolean>(ready)); i++) await new Promise((r) => setTimeout(r, 250));
  await wizard.eval(send);
  assert.ok(await wizard.click("Send"));
  const folded = await wizard.waitFor(/✓ 2 steps · last: List files[\s\S]*Done: show your steps/);
  assert.doesNotMatch(folded, /Read README\.md|Look at the readme/);
  await wizard.eval(`[...document.querySelectorAll(".entry--steps summary")].at(-1).click()`);
  await wizard.waitFor(/Look at the readme first\.[\s\S]*Read README\.md[\s\S]*List files/);
  const heights = await wizard.eval<number[]>(
    `[...[...document.querySelectorAll(".entry--steps .steps")].at(-1).children].map((li) => li.getBoundingClientRect().height)`,
  );
  assert.ok(heights.length === 3 && heights.every((h) => h < 40), `each step is one line, got ${heights}`);
});

test("the agent's Markdown shows as formatted text and code blocks, not raw marks", async () => {
  await wizard.eval(
    `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = "reply in markdown"; t.dispatchEvent(new Event("input")); })()`,
  );
  assert.ok(await wizard.click("Send"));
  await wizard.waitFor(/Done: reply in markdown/);
  const code = `[...document.querySelectorAll(".entry--agent pre.code")].map((p) => p.textContent)`;
  for (let i = 0; i < 40 && (await wizard.eval<string[]>(code)).length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(await wizard.eval<string[]>(code), ["npm test"]);
  assert.equal(await wizard.eval<string>(`[...document.querySelectorAll(".entry--agent strong")].at(-1)?.textContent`), "this");
  assert.doesNotMatch(await wizard.text(), /```|\*\*this\*\*/);
});

test("the setup bar says the repo needs npm ci, and Check again clears it once it is done", async () => {
  const text = await wizard.waitFor(/Missing on this computer/);
  assert.match(text, /Repo packages: Run npm ci in the repo once/);
  mkdirSync(join(repo, "node_modules", "tsx"), { recursive: true });
  assert.ok(await wizard.click("Check again"));
  for (let i = 0; i < 40 && /Repo packages/.test(await wizard.text()); i++) await new Promise((r) => setTimeout(r, 250));
  assert.doesNotMatch(await wizard.text(), /Repo packages/);
});

test("basic accessibility: main heading, keyboard-reachable transcript, readable inactive titles, pixel font", async () => {
  assert.equal(await wizard.eval<string>(`document.querySelector("h1")?.textContent.trim()`), "FACTORY WIZARD");
  assert.equal(await wizard.eval<string | null>(`document.querySelector(".transcript")?.getAttribute("tabindex")`), "0");
  const inactive = await wizard.eval<string | null>(
    `(() => { const h = document.querySelector(".window--inactive h2"); return h ? getComputedStyle(h).color : null; })()`,
  );
  if (inactive) assert.equal(inactive, "rgb(27, 42, 30)");
  assert.match(await wizard.eval<string>(`getComputedStyle(document.querySelector(".button")).fontFamily`), /Pixelify/);
});

test("New project on the Project page fills in the origin repo, writes factory/projects/<name>/ and selects the new project", async () => {
  assert.ok(await wizard.openPage("Project"));
  assert.ok(await wizard.click("New project"));
  assert.equal(await wizard.eval<string>(`document.querySelector('input[aria-label="GitHub repo"]').value`), "acme/demo");
  await wizard.eval(`(() => {
    const fill = (label, value) => { const i = document.querySelector('input[aria-label="' + label + '"]'); i.value = value; i.dispatchEvent(new Event("input")); };
    fill("Project name", "invoices");
    fill("What it is for", "Invoice app for finance");
    fill("GitHub repo", "acme/invoices");
  })()`);
  assert.ok(await wizard.click("Create"));
  const text = await wizard.waitFor(/Invoice app for finance/);
  assert.match(text, /acme\/invoices \(main\)/);
  const yaml = readFileSync(join(repo, "factory/projects/invoices/project.yaml"), "utf8");
  assert.match(yaml, /^name: invoices$/m);
  assert.match(yaml, /github: acme\/invoices/);
});
