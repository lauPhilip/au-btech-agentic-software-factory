// File checks from rules/code.md: comments only in the header at the top of a file, and at most 300 lines of code.
import { existsSync, readFileSync } from "node:fs";
import type { Violation } from "./commits.js";

export const MAX_CODE_LINES = 300;
export const CODE_EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".cjs", ".scss", ".css"];

const LINE_COMMENT = /^\s*(\/\/|\/\*)/;

export function isCodeFile(path: string): boolean {
  return CODE_EXTENSIONS.some((ext) => path.endsWith(ext));
}

export function commentLines(lines: string[]): boolean[] {
  let inBlock = false;
  return lines.map((line) => {
    const starts = !inBlock && /^\s*\/\*/.test(line);
    const comment = inBlock || LINE_COMMENT.test(line);
    if (starts) inBlock = !line.slice(line.indexOf("/*") + 2).includes("*/");
    else if (inBlock && line.includes("*/")) inBlock = false;
    return comment;
  });
}

export function checkFile(path: string, text: string): Violation[] {
  const lines = text.split("\n");
  const comments = commentLines(lines);
  const violations: Violation[] = [];
  let i = lines[0]?.startsWith("#!") ? 1 : 0;
  while (i < lines.length && (comments[i] || lines[i].trim() === "")) i++;

  for (let n = i; n < lines.length; n++) {
    if (comments[n]) {
      violations.push({ sha: path, rule: "comment-placement", detail: `line ${n + 1}: comments are only allowed at the top of a file` });
    }
  }
  const code = lines.filter((l, n) => l.trim() !== "" && !comments[n]).length;
  if (code > MAX_CODE_LINES) {
    violations.push({ sha: path, rule: "file-size", detail: `${code} lines of code; split or refactor to at most ${MAX_CODE_LINES}` });
  }
  return violations;
}

export function checkFiles(paths: string[]): Violation[] {
  return paths
    .filter((p) => isCodeFile(p) && existsSync(p))
    .flatMap((p) => checkFile(p, readFileSync(p, "utf8")));
}
