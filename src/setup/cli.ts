// `factory setup --organisation <name> --owner @<handle> [--mode manual|auto] [--ref <tag>] [--template <path or gh:owner/repo>]`: sets up the
// factory in the repo in the current folder in one command, with the same steps as the Wizard's setup page (steps.ts). Prints one ✓ or ✗ line
// per step, then that step's log. The template version defaults to the tag of this CLI's own version, so app, CLI and rules fit.
import { readFileSync } from "node:fs";
import { checkAnswers, realRun, runSetup, setupSteps, type Answers } from "./steps.js";

export function ownVersion(): string {
  return (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;
}

export function readAnswers(args: string[], version: string): Answers {
  const flag = (name: string) => {
    const at = args.indexOf(`--${name}`);
    return at > 0 ? (args[at + 1] ?? "") : undefined;
  };
  const mode = flag("mode") ?? "manual";
  return {
    organisation: flag("organisation") ?? "",
    owner: flag("owner") ?? "",
    mode: mode as Answers["mode"],
    ref: flag("ref") ?? `v${version}`,
    ...(flag("template") ? { template: flag("template") } : {}),
  };
}

export async function setup(args: string[], dir = "."): Promise<number> {
  const answers = readAnswers(args, ownVersion());
  const wrong = checkAnswers(answers);
  if (wrong) {
    console.error(`✗ setup: ${wrong}`);
    return 2;
  }
  const steps = setupSteps();
  const factory = [process.execPath, ...process.execArgv, process.argv[1]];
  const results = await runSetup({ dir, answers, run: realRun, factory }, steps, 0, (r) => {
    const title = steps.find((s) => s.id === r.id)?.title ?? r.id;
    (r.ok ? console.log : console.error)(`${r.ok ? "✓" : "✗"} ${title}${r.skipped ? " (skipped)" : ""}`);
    r.log.forEach((l) => (r.ok ? console.log : console.error)(`  ${l}`));
  });
  if (results.some((r) => !r.ok)) return 1;
  console.log(`✓ setup: done. Check factory/autonomy.yaml, then commit on the factory-setup branch.`);
  return 0;
}
