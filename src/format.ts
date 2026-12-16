// `factory format [range] [--write]`: Prettier on the files a change touches, not the whole repo, so no big reformat PR is needed.
// Each file is formatted the first time a change touches it; if it then passes 300 lines, the max-lines rule asks for a split in that change.
// Reads the prettier key in package.json (printWidth 160) and .prettierignore. Only TypeScript and SCSS files are checked. Prettier is loaded from the repo's
// node_modules at run time, not bundled into the CLI, and only when the change touches such a file, so a .NET or Java repo needs no Prettier.
// If Prettier is missing there, the check fails with how to install it instead of a stack trace.
import type * as PrettierApi from "prettier";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Violation } from "./checks/commits.js";

const FORMATTED = /\.(ts|mts|cts|scss)$/;

type Prettier = typeof PrettierApi;
const PRETTIER = "prettier";

export async function checkFormat(
  files: string[],
  root = ".",
  write = false,
  load = (): Promise<Prettier> => import(PRETTIER) as Promise<Prettier>,
): Promise<Violation[]> {
  const targets = files.filter((f) => FORMATTED.test(f));
  if (targets.length === 0) return [];
  let prettier: Prettier;
  try {
    prettier = await load();
  } catch {
    return [
      {
        sha: targets[0],
        rule: "format",
        detail: 'Prettier is not installed; run "npm install --save-dev prettier", or remove the format check from factory/wizard.yaml',
      },
    ];
  }
  const ignore = join(root, ".prettierignore");
  const out: Violation[] = [];
  for (const file of targets) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const info = await prettier.getFileInfo(path, { ignorePath: existsSync(ignore) ? ignore : undefined });
    if (info.ignored) continue;
    const text = readFileSync(path, "utf8");
    const options = { ...(await prettier.resolveConfig(path)), filepath: path };
    if (await prettier.check(text, options)) continue;
    if (write) writeFileSync(path, await prettier.format(text, options));
    else out.push({ sha: file, rule: "format", detail: 'not formatted; run "factory format --write" and commit the result' });
  }
  return out;
}
