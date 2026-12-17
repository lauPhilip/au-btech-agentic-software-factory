// The Wizard's own setup steps, on top of src/setup/steps.ts: the first project (project.yaml and context.md through createProject, with
// the agent picked in step 3) and agent_hosts, for repos whose build fetches from hosts outside the Wizard's default list (Maven, Go,
// crates, RubyGems, cdnjs through libman.json). agent_hosts replaces the default list, so the step writes the defaults plus the extras.
// hostHints looks at the top two folder levels only, so a big repo is quick. projectName turns a folder name into a valid project name.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseDocument } from "yaml";
import { DEFAULT_CONFIG, readConfig } from "./config.ts";
import { createProject, setProjectAgent } from "./projects.ts";
import type { Step } from "../../src/setup/steps.ts";

const HINTS: { file: RegExp; hosts: string[] }[] = [
  { file: /^(pom\.xml|build\.gradle(\.kts)?)$/, hosts: ["repo.maven.apache.org", "repo1.maven.org", "services.gradle.org", "plugins.gradle.org"] },
  { file: /^go\.mod$/, hosts: ["proxy.golang.org", "sum.golang.org"] },
  { file: /^Cargo\.toml$/, hosts: ["crates.io", "index.crates.io", "static.crates.io"] },
  { file: /^Gemfile$/, hosts: ["rubygems.org", "index.rubygems.org"] },
  { file: /^libman\.json$/, hosts: ["api.cdnjs.com", "cdnjs.cloudflare.com"] },
];

export interface FirstProject {
  name: string;
  description: string;
  agent: string;
  github: string;
  hosts: string[];
}

function files(dir: string, depth = 2): string[] {
  const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith(".") && e.name !== "node_modules");
  const here = entries.filter((e) => e.isFile()).map((e) => e.name);
  return depth <= 1 ? here : [...here, ...entries.filter((e) => e.isDirectory()).flatMap((e) => files(join(dir, e.name), depth - 1))];
}

export function hostHints(dir: string): string[] {
  const found = files(dir);
  return [...new Set(HINTS.filter((h) => found.some((f) => h.file.test(f))).flatMap((h) => h.hosts))];
}

export function projectName(folder: string): string {
  return (
    basename(folder)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "main"
  );
}

export function checkProject(p: FirstProject): string | undefined {
  if (!/^[a-z0-9-]+$/.test(p.name)) return "A project name uses small letters, digits and dashes only.";
  if (!p.description.trim()) return "Say in one line what the project is for.";
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(p.github)) return "The GitHub repo is owner/name. Add a GitHub remote to the repo first.";
  return undefined;
}

function writeHosts(dir: string, extra: string[]): void {
  const path = join(dir, "factory/wizard.yaml");
  if (!extra.length || !existsSync(path)) return;
  const yaml = parseDocument(readFileSync(path, "utf8"));
  yaml.set("agent_hosts", [...new Set([...(DEFAULT_CONFIG.agentHosts ?? []), ...extra])]);
  writeFileSync(path, yaml.toString());
}

export function projectStep(p: FirstProject): Step {
  return {
    id: "project",
    title: `Add the first project, ${p.name}`,
    run: (ctx) => {
      if (!existsSync(join(ctx.dir, "factory/projects", p.name))) createProject(ctx.dir, p.name, p.description, p.github);
      if (p.agent) setProjectAgent(ctx.dir, p.name, p.agent, Object.keys(readConfig(ctx.dir).agents.profiles));
      writeHosts(ctx.dir, p.hosts);
      const log = [`Added factory/projects/${p.name} for ${p.github}.`, ...(p.hosts.length ? [`Agents may also reach ${p.hosts.join(", ")}.`] : [])];
      return Promise.resolve({ id: "project", ok: true, log });
    },
  };
}
