// Wizard projects: reads each project's repos, thread settings and context from factory/projects/<name>/ in a repo, and keeps the
// machine-local list of repos the user opened, with the local checkout path for each GitHub repo.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";

export interface ProjectRepo {
  github: string;
  main?: boolean;
}

export interface Project {
  name: string;
  description: string;
  agent?: string;
  repos: ProjectRepo[];
  connectors?: string[];
  threads: { approval: "ask" | "auto"; workspace: "local" | "cloud"; max_parallel?: number };
  context: string;
  notes: { path: string; text: string }[];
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
    ? readdirSync(notesDir).filter((f) => f.endsWith(".md")).sort().map((f) => ({ path: `${DIR}/${name}/notes/${f}`, text: readFileSync(join(notesDir, f), "utf8") }))
    : [];
  return { ...project, context, notes };
}

export function mainRepo(project: Project): ProjectRepo {
  return project.repos.find((r) => r.main) ?? project.repos[0];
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
