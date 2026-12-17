// Wizard projects: reads each project's repos, thread settings and context from factory/projects/<name>/ in a repo, sets a project's agent from
// the UI (keeping the file's comments), creates a new project from the UI (its GitHub repo filled in from the git remote origin), and keeps the machine-local list of repos the user opened, with the local checkout path for each GitHub repo.
// readProject also reads the project's context files and my notes (mine.ts). A hand-written project.yaml may leave out threads (then ask
// first, run locally) or repos, so the Project page never breaks on a short file.
// Each project repo has a state: linked (checked out here, with a factory/ folder), not linked (no checkout known), or read only (no factory/ folder, so threads cannot start there).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parse, parseDocument } from "yaml";
import type { Hub } from "./hub.ts";
import { isFactoryRepo } from "./repos.ts";
import { readContextItems } from "../../src/context.ts";
import { readMine } from "./mine.ts";

export interface ProjectRepo {
  github: string;
  main?: boolean;
  about?: string;
}

type RepoState = "linked" | "not linked" | "read only";

export interface RepoStatus extends ProjectRepo {
  state: RepoState;
  path?: string;
}

export interface Project {
  name: string;
  description: string;
  agent?: string;
  model?: string;
  review_by?: string;
  context_files?: string[];
  repos: ProjectRepo[];
  connectors?: string[];
  threads: { approval: "ask" | "auto"; workspace: "local" | "cloud"; max_parallel?: number };
  context: string;
  notes: { path: string; text: string }[];
  files?: { path: string; text: string }[];
  mine?: { path: string; text: string }[];
}

const DIR = "factory/projects";

export function readProjects(repo: string): Project[] {
  const dir = join(repo, DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "project.yaml")))
    .map((d) => readProject(repo, d.name));
}

export function readProject(repo: string, name: string): Project {
  const dir = join(repo, DIR, name);
  const project = parse(readFileSync(join(dir, "project.yaml"), "utf8"));
  const context = existsSync(join(dir, "context.md")) ? readFileSync(join(dir, "context.md"), "utf8") : "";
  const notesDir = join(dir, "notes");
  const notes = existsSync(notesDir)
    ? readdirSync(notesDir)
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => ({ path: `${DIR}/${name}/notes/${f}`, text: readFileSync(join(notesDir, f), "utf8") }))
    : [];
  const files = readContextItems(repo, name, project.context_files ?? [])
    .filter((i) => i.kind === "file")
    .map((i) => ({ path: i.name, text: i.text }));
  const mine = readMine(repo, name);
  const threads = { approval: "ask", workspace: "local", ...(project.threads ?? {}) };
  return { ...project, repos: project.repos ?? [], threads, context, notes, ...(files.length > 0 && { files }), ...(mine.length > 0 && { mine }) };
}

export function setProjectAgent(repo: string, name: string, agent: string, agents: string[]): void {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`bad project name "${name}"`);
  if (agent && !agents.includes(agent)) throw new Error(`no agent profile "${agent}"`);
  const file = join(repo, DIR, name, "project.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  if (agent) doc.set("agent", agent);
  else doc.delete("agent");
  writeFileSync(file, doc.toString());
}

export function registerProjectAgent(hub: Hub, repo: string, agents: () => string[]): void {
  hub.on("project.agent", (e, reply) => {
    const { name, agent } = (e.data ?? {}) as { name?: string; agent?: string };
    try {
      setProjectAgent(repo, String(name), String(agent ?? ""), agents());
      reply({ type: "project.agent", data: { name, agent: agent || undefined } });
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
}

export function createProject(repo: string, name: string, description: string, github: string): Project {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("a project name uses small letters, digits and dashes only");
  if (!description.trim()) throw new Error("say in one line what the project is for");
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(github)) throw new Error("the repo is owner/name, as on GitHub");
  const dir = join(repo, DIR, name);
  if (existsSync(dir)) throw new Error(`project "${name}" already exists`);
  mkdirSync(dir, { recursive: true });
  const yaml = [
    "# Factory Wizard project: the repos the lead agent and its threads work on, and how threads start. Context for the agents is in context.md next to this file.",
    "# threads.approval: ask means the lead asks a person before each new thread; auto lets the lead orchestrate threads itself.",
    "# context_files: repo files the lead reads at every start. It passes a thread only the parts that thread needs.",
    "",
    "version: 1",
    `name: ${name}`,
    `description: ${JSON.stringify(description.trim())}`,
    "repos:",
    `  - github: ${github}`,
    "    main: true",
    ...(existsSync(join(repo, "AGENTS.md")) ? ["context_files:", "  - AGENTS.md"] : []),
    "threads:",
    "  approval: ask",
    "  workspace: local",
    "  max_parallel: 3",
    "",
  ].join("\n");
  writeFileSync(join(dir, "project.yaml"), yaml);
  writeFileSync(
    join(dir, "context.md"),
    `# Project context: ${name}\n\nStanding context that the Factory Wizard gives the lead agent at the start of every chat. Keep it short.\n\n## Goal\n\n${description.trim()}\n`,
  );
  return readProject(repo, name);
}

export function originRepo(repo: string): string {
  try {
    const url = execFileSync("git", ["-C", repo, "remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    }).trim();
    return /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(url)?.[1] ?? "";
  } catch {
    return "";
  }
}

export function registerProjectCreate(hub: Hub, repo: string): void {
  hub.on("project.create", (e, reply) => {
    const { name, description, github } = (e.data ?? {}) as { name?: string; description?: string; github?: string };
    try {
      const p = createProject(repo, String(name ?? ""), String(description ?? ""), String(github ?? ""));
      hub.broadcast({ type: "project.created", data: { name: p.name, description: p.description, repos: p.repos, threads: p.threads } });
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
}

export function mainRepo(project: Project): ProjectRepo {
  return project.repos.find((r) => r.main) ?? project.repos[0];
}

export function repoStates(project: Pick<Project, "repos">, home: string, paths: Record<string, string>): RepoStatus[] {
  const main = mainRepo(project as Project);
  return project.repos.map((r) => {
    const path = r === main ? home : paths[r.github];
    if (!path || !existsSync(path)) return { ...r, state: "not linked" };
    return { ...r, path, state: isFactoryRepo(path) ? "linked" : "read only" };
  });
}

interface Settings {
  repos: Record<string, string>;
}

export class ProjectStore {
  constructor(private readonly file: string) {}

  repos(): Record<string, string> {
    if (!existsSync(this.file)) return {};
    return (JSON.parse(readFileSync(this.file, "utf8")) as Settings).repos ?? {};
  }

  link(github: string, path: string): void {
    if (!existsSync(join(path, ".git"))) throw new Error(`${path} is not a git checkout`);
    this.save({ repos: { ...this.repos(), [github]: resolve(path) } });
  }

  unlink(github: string): void {
    const repos = this.repos();
    delete repos[github];
    this.save({ repos });
  }

  path(github: string): string | undefined {
    return this.repos()[github];
  }

  projects(): Project[] {
    const seen = new Set<string>();
    return Object.values(this.repos())
      .flatMap((path) => readProjects(path))
      .filter((p) => !seen.has(p.name) && seen.add(p.name));
  }

  private save(settings: Settings): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(settings, null, 2)}\n`);
  }
}
