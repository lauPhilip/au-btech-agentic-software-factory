// Unit tests for the agent env: the Wizard's own ripgrep first on PATH with USE_BUILTIN_RIPGREP=0, and the agent's folder recorded as trusted
// in a Wizard-owned CLAUDE_CONFIG_DIR, keeping what Claude Code already saved there. For Gemini: workspace trust by env and its rg lookup off.
// Every process the Wizard starts hides its console window. Agent profiles come from wizard.yaml, commercial and local.
// An agent that crashes before it answers shows its last error line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { spawnAgent, stopAgent, stopAll, track } from "../wizard/server/runner.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { agentEnv, geminiGrep, ripgrepDir, trustFolder, trustKeys } from "../wizard/server/agent-env.ts";
import { hiddenArgs, hideConsoleWindows, type Starters } from "../wizard/server/consoles.ts";
import * as childProcess from "node:child_process";
import { promisify } from "node:util";
import { readConfig } from "../wizard/server/sessions.ts";
import { isLocal, pickAgent, readAgents } from "../wizard/server/agents.ts";

test("an agent starts with the shipped ripgrep first on PATH and its folder trusted in its own Claude login folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agent-env-"));
  const config = join(dir, "claude-home");
  const script =
    "const e = process.env; require('fs').writeFileSync('env.txt', [e.USE_BUILTIN_RIPGREP, (e.PATH ?? e.Path).split(require('path').delimiter)[0]].join(' '))";
  const { child } = spawnAgent({ command: "node", args: ["-e", script], env: { CLAUDE_CONFIG_DIR: config, USE_BUILTIN_RIPGREP: "" } }, dir);
  await new Promise((done) => child.on("exit", done));
  assert.equal(readFileSync(join(dir, "env.txt"), "utf8"), `0 ${ripgrepDir()}`);
  assert.ok(existsSync(join(ripgrepDir()!, process.platform === "win32" ? "rg.exe" : "rg")), "the Wizard ships ripgrep for this platform");
  const saved = JSON.parse(readFileSync(join(config, ".claude.json"), "utf8")) as { projects: Record<string, { hasTrustDialogAccepted?: boolean }> };
  assert.equal(saved.projects[dir].hasTrustDialogAccepted, true);
});

test("trust is added once, keeps the rest of .claude.json, and uses Claude Code's forward-slash key on Windows; the installed app finds its own ripgrep", () => {
  const config = mkdtempSync(join(tmpdir(), "claude-home-"));
  writeFileSync(join(config, ".claude.json"), JSON.stringify({ oauthAccount: { email: "a@b.dk" }, projects: { "/repo": { allowedTools: ["x"] } } }));
  assert.equal(trustFolder(config, "/repo", "linux"), true);
  assert.equal(trustFolder(config, "/repo", "linux"), false);
  assert.deepEqual(JSON.parse(readFileSync(join(config, ".claude.json"), "utf8")), {
    oauthAccount: { email: "a@b.dk" },
    projects: { "/repo": { allowedTools: ["x"], hasTrustDialogAccepted: true } },
  });
  writeFileSync(join(config, ".claude.json"), "{ not json");
  assert.equal(trustFolder(config, "/repo", "linux"), false);
  assert.deepEqual(trustKeys("C:\\Users\\lau\\repo", "win32"), ["C:/Users/lau/repo", "C:\\Users\\lau\\repo"]);
  assert.equal(agentEnv({}, undefined, { Path: "C:\\Windows" }, "D:\\rg").Path, `D:\\rg${delimiter}C:\\Windows`);
  assert.equal(agentEnv({ USE_BUILTIN_RIPGREP: "1" }, undefined, {}, "D:\\rg").USE_BUILTIN_RIPGREP, "1");
  assert.equal(agentEnv({}, undefined, { PATH: "/bin" }, null).USE_BUILTIN_RIPGREP, undefined);
  const resources = mkdtempSync(join(tmpdir(), "resources-"));
  mkdirSync(join(resources, "ripgrep"));
  writeFileSync(join(resources, "ripgrep", "rg.exe"), "");
  assert.equal(ripgrepDir("win32", "x64", resources), join(resources, "ripgrep"));
});

test("every process the Wizard starts hides its console window, keeps the caller's options, and promisified execFile still gives stdout", async () => {
  const cb = () => {};
  assert.deepEqual(hiddenArgs(["git"]), ["git", { windowsHide: true }]);
  assert.deepEqual(hiddenArgs(["git", ["status"]]), ["git", ["status"], { windowsHide: true }]);
  assert.deepEqual(hiddenArgs(["git", ["status"], { cwd: "/r" }]), ["git", ["status"], { windowsHide: true, cwd: "/r" }]);
  assert.deepEqual(hiddenArgs(["npm test", { shell: true, windowsHide: false }]), ["npm test", { windowsHide: false, shell: true }]);
  assert.deepEqual(hiddenArgs(["gh", ["api"], cb]), ["gh", ["api"], { windowsHide: true }, cb]);
  assert.deepEqual(hiddenArgs(["ls", cb]), ["ls", { windowsHide: true }, cb]);
  const target = { ...childProcess } as unknown as Starters;
  hideConsoleWindows(target);
  hideConsoleWindows(target);
  const { stdout } = await promisify(target.execFile as typeof childProcess.execFile)(process.execPath, ["-e", "console.log('hidden')"]);
  assert.equal(stdout.trim(), "hidden");
  const seen: unknown[][] = [];
  const fake = Object.fromEntries(
    ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"].map((n) => [n, (...a: unknown[]) => seen.push(a)]),
  ) as unknown as Starters;
  hideConsoleWindows(fake);
  fake.spawn("npx", ["agent"], { cwd: "/r" });
  fake.execSync("git status");
  assert.deepEqual(seen, [
    ["npx", ["agent"], { windowsHide: true, cwd: "/r" }],
    ["git status", { windowsHide: true }],
  ]);
});

test("a Gemini agent with a Wizard-owned home trusts its folder and skips the rg lookup, keeping settings someone chose", () => {
  const home = mkdtempSync(join(tmpdir(), "gemini-home-"));
  const settings = join(home, ".gemini", "settings.json");
  assert.equal(agentEnv({ GEMINI_CLI_HOME: home }, home, {}, null).GEMINI_CLI_TRUST_WORKSPACE, "true");
  assert.deepEqual(JSON.parse(readFileSync(settings, "utf8")), { tools: { useRipgrep: false } });
  assert.equal(geminiGrep(home), false);
  writeFileSync(settings, JSON.stringify({ tools: { useRipgrep: true }, ui: { theme: "x" } }));
  assert.equal(geminiGrep(home), false);
  assert.equal(agentEnv({ GEMINI_CLI_HOME: home }, home, { GEMINI_CLI_TRUST_WORKSPACE: "false" }, null).GEMINI_CLI_TRUST_WORKSPACE, "false");
  assert.equal(agentEnv({}, home, {}, null).GEMINI_CLI_TRUST_WORKSPACE, undefined);
});

test(
  "stopping an agent ends its whole process tree on Windows, where it runs under cmd.exe, and kills it elsewhere; quitting stops all",
  { timeout: 60_000 },
  async () => {
    const runs: string[][] = [];
    const fake = ((command: string, args: string[]) => (runs.push([command, ...args]), { on: () => undefined })) as unknown as typeof spawn;
    const wait = ["-e", "setTimeout(() => {}, 30000)"];
    const exited = (c: ChildProcess) => new Promise((done) => (c.exitCode !== null || c.signalCode !== null ? done(0) : c.on("exit", done)));
    const { child } = spawnAgent({ command: "node", args: wait }, tmpdir());
    stopAgent(child, "win32", fake);
    assert.deepEqual(runs, [["taskkill", "/pid", String(child.pid), "/T", "/F"]]);
    const started = Date.now();
    stopAgent(child);
    await exited(child);
    const left = [spawnAgent({ command: "node", args: wait }, tmpdir()).child, track(spawn("node", wait))];
    const stopped = stopAll();
    await Promise.all(left.map(exited));
    assert.deepEqual([stopped, stopAll(), Date.now() - started < 20_000], [2, 0, true]);
  },
);

test("agent profiles: commercial and local agents from wizard.yaml, the old single agent form, and env for the agent process", async () => {
  const { agents, quietMinutes } = readConfig(".");
  assert.equal(quietMinutes, 10);
  assert.equal(agents.default, "claude");
  assert.deepEqual(Object.keys(agents.profiles), ["claude", "codex", "gemini", "local"]);
  assert.equal(pickAgent(agents, "local").profile.env?.ANTHROPIC_BASE_URL, "http://localhost:11434");
  assert.ok(isLocal(pickAgent(agents, "local").profile) && !isLocal(pickAgent(agents).profile));
  const local = pickAgent(agents, "local").profile;
  assert.ok(isLocal({ ...local, env: { OLLAMA_HOST: "127.0.0.1:11434" } }));
  assert.ok(!isLocal({ ...local, env: { ANTHROPIC_BASE_URL: "https://ollama.com" } }));
  assert.throws(() => pickAgent(agents, "nope"), /no agent profile "nope"/);
  assert.equal(pickAgent(agents, "local", "qwen3:8b").profile.env?.ANTHROPIC_MODEL, "qwen3:8b");
  assert.equal(local.env?.ANTHROPIC_MODEL, "qwen3-coder:30b");
  assert.equal(pickAgent(agents, "codex", "gpt-x").profile, agents.profiles.codex);
  assert.deepEqual(readAgents({ command: "my-agent", args: ["acp"] }, undefined).profiles, {
    claude: { command: "my-agent", args: ["acp"], env: {}, local: false },
  });
  assert.throws(() => readAgents("codex", {}), /agent "codex" is not in agents/);
  assert.throws(() => readAgents("x", { x: { args: [] } }), /needs a command/);
  assert.ok(local.slim && !pickAgent(agents).profile.slim, "local profiles are slim by default, commercial ones full");
  const big = readAgents("big", { big: { command: "npx", local: true, prompt: "full" }, tiny: { command: "npx", prompt: "slim" } }).profiles;
  assert.deepEqual([big.big.slim, big.tiny.slim], [undefined, true]);
  assert.throws(() => readAgents("x", { x: { command: "npx", prompt: "small" } }), /prompt is slim or full/);
  const dir = mkdtempSync(join(tmpdir(), "agent-env-"));
  const script = "require('fs').writeFileSync('env.txt', process.env.ANTHROPIC_BASE_URL)";
  const { child } = spawnAgent({ command: "node", args: ["-e", script], env: { ANTHROPIC_BASE_URL: "http://localhost:1234" } }, dir);
  await new Promise((done) => child.on("exit", done));
  assert.equal(readFileSync(join(dir, "env.txt"), "utf8"), "http://localhost:1234");
});

test("an agent that crashes before it answers shows its last error line in its row", async () => {
  const { probe, errorLine } = await import("../wizard/server/signin.ts");
  const { spawnConnect } = await import("../wizard/server/worktree.ts");
  const script =
    "console.error('npm warn something'); console.error(\"Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'agent-command.js'\"); console.error('  at x'); process.exit(1)";
  const profile = { command: "node", args: ["-e", script], env: {}, local: false };
  const status = await probe(spawnConnect, "claude", profile, tmpdir(), 30_000);
  assert.match(status.error ?? "", /: Error \[ERR_MODULE_NOT_FOUND\]: Cannot find module 'agent-command.js'$/);
  assert.equal(errorLine("first\nlast\n"), "last");
  assert.equal(errorLine(""), "");
});
