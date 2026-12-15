// `factory format [range] [--write]`: Prettier on the files a change touches, not the whole repo, so no big reformat PR is needed.
// Each file is formatted the first time a change touches it; if it then passes 300 lines, the max-lines rule asks for a split in that change.
// Reads the prettier key in package.json (printWidth 160) and .prettierignore. Only TypeScript and SCSS files are checked. Prettier is loaded from the repo's
// node_modules at run time, not bundled into the CLI.
import type * as Prettier from "prettier";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Violation } from "./checks/commits.js";

const FORMATTED = /\.(ts|mts|cts|scss)$/;

export async function checkFormat(files: string[], root = ".", write = false): Promise<Violation[]> {
  const name = "prettier";
  const prettier = (await import(name)) as typeof Prettier;
  const ignore = join(root, ".prettierignore");
  const out: Violation[] = [];
  for (const file of files.filter((f) => FORMATTED.test(f))) {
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
