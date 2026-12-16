// Readiness check for a repo before agents work in it: reads factory/wizard.yaml and factory/autonomy.yaml and lists what would block an agent,
// such as no test command, a program missing from PATH, tracked secret files or no zone agents may work in. No dead-code tool is a warning. With run, it also runs each check
// once on the current commit, since a check that already fails makes every thread look broken. The probe does the I/O, so tests can fake it.
// A check that runs an npm script package.json does not have blocks at once, without running, with a plain fix. A failed run's fix shows
// its last useful line, not npm's "complete log" path. {base} becomes HEAD, since no agent has changed anything yet.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { parse } from "yaml";
import { readScripts, scriptOf } from "./init.js";

type Level = "ok" | "warn" | "block";

export interface Item {
  name: string;
  level: Level;
  detail: string;
  fix?: string;
}

export interface Probe {
  has(program: string): boolean;
  run(command: string): { ok: boolean; output: string };
  tracked(): string[];
  ghSignedIn(): boolean;
}

interface Step {
  name: string;
  run?: string;
  tests?: string;
}

const SECRETS = [/(^|\/)\.env(\..+)?$/, /\.(pem|key|pfx|p12)$/, /(^|\/)id_(rsa|ed25519)[^/]*$/];
const MARK: Record<Level, string> = { ok: "✓", warn: "!", block: "✗" };

const yamlAt = (repo: string, path: string): Record<string, unknown> | undefined =>
  existsSync(join(repo, path)) ? (parse(readFileSync(join(repo, path), "utf8")) ?? {}) : undefined;

const program = (command: string) => command.trim().split(/\s+/)[0] ?? "";

function agentCommand(config: Record<string, unknown>): string {
  const agents = (config.agents ?? {}) as Record<string, { command?: string }>;
  const name = typeof config.agent === "string" ? config.agent : "claude";
  return agents[name]?.command ?? "npx";
}

const lastLine = (output: string) =>
  output
    .trim()
    .split("\n")
    .filter((l) => l.trim() && !/complete log of this run/.test(l))
    .slice(-1)[0] ?? "";

function stepItems(steps: Step[], probe: Probe, run: boolean, scripts: Set<string>): Item[] {
  const items: Item[] = [];
  const tests = steps.some((s) => s.tests || /test/i.test(s.name));
  items.push(
    tests
      ? { name: "tests", level: "ok", detail: "a tests check is set" }
      : {
          name: "tests",
          level: "block",
          detail: "no tests check, so agents cannot show a change works",
          fix: "add a check with run: and tests: under checks in factory/wizard.yaml",
        },
  );
  for (const step of steps.filter((s) => s.run)) {
    const prog = program(step.run!);
    if (!probe.has(prog)) {
      items.push({ name: `check ${step.name}`, level: "block", detail: `"${prog}" is not on PATH`, fix: `install ${prog}, or change the run command` });
      continue;
    }
    const script = scriptOf(step.run!);
    if (script !== undefined && !scripts.has(script)) {
      items.push({
        name: `check ${step.name}`,
        level: "block",
        detail: `runs the npm script "${script}", which package.json does not have`,
        fix: `remove this check from factory/wizard.yaml, or add a "${script}" script`,
      });
      continue;
    }
    if (!run) continue;
    const result = probe.run(step.run!.replaceAll("{base}", "HEAD"));
    items.push(
      result.ok
        ? { name: `check ${step.name}`, level: "ok", detail: "passes on this commit" }
        : { name: `check ${step.name}`, level: "block", detail: "fails before any agent change", fix: `fix it first: ${lastLine(result.output)}`.trim() },
    );
  }
  return items;
}

function zoneItem(repo: string): Item {
  const map = yamlAt(repo, "factory/autonomy.yaml");
  if (!map) return { name: "zones", level: "block", detail: "no factory/autonomy.yaml", fix: "run factory init, or copy the template's autonomy map" };
  const zones = (map.zones ?? []) as { name: string; closed?: boolean }[];
  const open = zones.filter((z) => !z.closed).map((z) => z.name);
  return open.length > 0
    ? { name: "zones", level: "ok", detail: `agents may work in ${open.join(", ")}` }
    : { name: "zones", level: "block", detail: "every zone is closed", fix: "give one zone mode: manual in factory/autonomy.yaml" };
}

export function readiness(repo: string, probe: Probe, run = false): Item[] {
  const config = yamlAt(repo, "factory/wizard.yaml");
  const items: Item[] = [
    config
      ? { name: "config", level: "ok", detail: "factory/wizard.yaml found" }
      : {
          name: "config",
          level: "warn",
          detail: "no factory/wizard.yaml, so only the rule checks run",
          fix: "copy factory/wizard.yaml from the template and set your checks",
        },
  ];
  items.push(...stepItems((config?.checks ?? []) as Step[], probe, run, readScripts(repo)));
  const agent = agentCommand(config ?? {});
  items.push(
    probe.has(agent)
      ? { name: "agent", level: "ok", detail: `"${agent}" is on PATH` }
      : { name: "agent", level: "block", detail: `"${agent}" is not on PATH, so no agent can start`, fix: "install Node.js 22 or newer" },
  );
  items.push(
    probe.ghSignedIn()
      ? { name: "github", level: "ok", detail: "gh is signed in" }
      : {
          name: "github",
          level: "warn",
          detail: "gh is missing or not signed in, so threads cannot open pull requests",
          fix: "install the GitHub CLI and run gh auth login",
        },
  );
  items.push(zoneItem(repo));
  const tools = ((yamlAt(repo, "factory/health/tools.yaml")?.tools ?? []) as unknown[]).length;
  items.push(
    tools > 0
      ? { name: "dead code", level: "ok", detail: `${tools} dead-code tool(s) in factory/health/tools.yaml` }
      : {
          name: "dead code",
          level: "warn",
          detail: "no dead-code tool, so unused code piles up as agents work",
          fix: "run factory init, or list a tool in factory/health/tools.yaml (see rules/code-health.md)",
        },
  );
  const secrets = probe.tracked().filter((f) => SECRETS.some((p) => p.test(f)));
  items.push(
    secrets.length === 0
      ? { name: "secrets", level: "ok", detail: "no secret files in git" }
      : {
          name: "secrets",
          level: "block",
          detail: `secret files in git: ${secrets.join(", ")}`,
          fix: "remove them from git, rotate the secrets, and add them to .gitignore",
        },
  );
  return items;
}

export function formatReadiness(items: Item[]): string {
  const lines = items.map((i) => `${MARK[i.level]} ${i.name}: ${i.detail}${i.fix ? `\n    fix: ${i.fix}` : ""}`);
  const blocks = items.filter((i) => i.level === "block").length;
  lines.push(blocks === 0 ? "Ready for agents." : `${blocks} thing(s) block agents.`);
  return lines.join("\n");
}

function onPath(name: string): boolean {
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir && exts.some((e) => existsSync(join(dir, name + e)) || existsSync(join(dir, name))));
}

export function realProbe(repo: string): Probe {
  return {
    has: onPath,
    run: (command) => {
      const r = spawnSync(command, { cwd: repo, shell: true, encoding: "utf8", timeout: 15 * 60_000 });
      return { ok: r.status === 0, output: `${r.stdout ?? ""}${r.stderr ?? ""}` };
    },
    tracked: () => execFileSync("git", ["-C", repo, "ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean),
    ghSignedIn: () => {
      try {
        execFileSync("gh", ["auth", "status"], { cwd: repo, stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    },
  };
}
