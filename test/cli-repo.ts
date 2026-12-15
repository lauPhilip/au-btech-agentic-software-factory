// Helpers for the factory CLI tests: a temp git repo with the factory config, and `factory` run as a command on a CLI bundle built once per
// test process with esbuild, with its packages, so each call starts in about 0.08 s instead of 0.4 s through tsx. The tests are split over cli*.test.ts so they run at the same time.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

export const ROOT = resolve(import.meta.dirname, "..");
export const CLI = join(ROOT, "node_modules/.cache/factory-cli", `cli-${process.pid}.mjs`);
export const MODULES = fileURLToPath(new URL("../..", import.meta.resolve("tsx")));
export const TRAILER = "\n\nCo-authored-by: Ada <ada@example.org>";
const banner = 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);';
buildSync({
  entryPoints: [join(ROOT, "src/cli.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  banner: { js: banner },
  outfile: CLI,
  logLevel: "warning",
});
process.on("exit", () => rmSync(CLI, { force: true }));

export function repo(): { dir: string; commit: (message: string, files: Record<string, string>, author?: string) => void } {
  const dir = mkdtempSync(join(tmpdir(), "factory-cli-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  const commit = (message: string, files: Record<string, string>, author = "Ada") => {
    write(files);
    git("add", ".");
    git("-c", `user.name=${author}`, "-c", "user.email=ada@example.org", "commit", "-qm", message);
  };
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  for (const file of [
    "AGENTS.md",
    "factory/autonomy.yaml",
    "factory/autonomy.schema.json",
    "factory/project.schema.json",
    "factory/projects/factory/project.yaml",
    "factory/projects/factory/context.md",
    "factory/delivery.yaml",
    "factory/delivery.schema.json",
  ]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(dir, file));
  }
  commit("start", { ".gitignore": ".factory/\n" });
  return { dir, commit };
}

export function factory(dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  return factoryAs(undefined, dir, ...args);
}

export function factoryAs(opener: string | undefined, dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const env = { ...process.env, PR_OPENER: opener ?? "" };
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { code: run.status, out: run.stdout, err: run.stderr };
}
