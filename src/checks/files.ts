// File checks from rules/code.md: comments only in the header at the top of a file, and at most 300 lines of code.
// Which files count as code, and how each writes comments, comes from factory/files.yaml, so adopters can add C#, Java, Python and more.
import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

export const MAX_CODE_LINES = 300;
export const STYLES = {
  c: { line: /^\s*\/\//, block: /^\s*(\/\*)/ },
  hash: { line: /^\s*#/, block: null },
  python: { line: /^\s*#/, block: /^\s*("""|''')/ },
} as const;
export type Style = keyof typeof STYLES;
export type Languages = Partial<Record<Style, string[]>>;

export const DEFAULT_LANGUAGES: Languages = {
  c: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".scss", ".css", ".cs", ".java", ".kt", ".go"],
  python: [".py"],
};

export function readLanguages(path = "factory/files.yaml"): Languages | string {
  if (!existsSync(path)) return DEFAULT_LANGUAGES;
  const config = parse(readFileSync(path, "utf8")) ?? {};
  const languages = config.languages ?? {};
  for (const [style, extensions] of Object.entries(languages)) {
    if (!(style in STYLES)) return `unknown comment style "${style}"; use ${Object.keys(STYLES).join(", ")}`;
    if (!Array.isArray(extensions) || !extensions.every((e) => typeof e === "string" && e.startsWith("."))) {
      return `extensions for ${style} must be a list like [".cs"]`;
    }
  }
  return languages;
}

export function styleFor(path: string, languages: Languages = DEFAULT_LANGUAGES): Style | undefined {
  const lower = path.toLowerCase();
  return (Object.keys(languages) as Style[]).find((s) => languages[s]?.some((ext) => lower.endsWith(ext.toLowerCase())));
}

export function isCodeFile(path: string, languages: Languages = DEFAULT_LANGUAGES): boolean {
  return styleFor(path, languages) !== undefined;
}

export function commentLines(lines: string[], style: Style = "c"): boolean[] {
  const { line: comment, block } = STYLES[style];
  let closer: string | null = null;
  return lines.map((line) => {
    if (closer !== null) {
      if (line.includes(closer)) closer = null;
      return true;
    }
    const open = block?.exec(line)?.[1];
    if (open) {
      const close = open === "/*" ? "*/" : open;
      if (!line.slice(line.indexOf(open) + open.length).includes(close)) closer = close;
      return true;
    }
    return comment.test(line);
  });
}

export function checkFile(path: string, text: string, style: Style = styleFor(path) ?? "c"): Violation[] {
  const lines = text.split("\n");
  const comments = commentLines(lines, style);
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

export function checkFiles(paths: string[], languages: Languages | string = readLanguages()): Violation[] {
  if (typeof languages === "string") return [{ sha: "factory/files.yaml", rule: "files-config", detail: languages }];
  return paths.flatMap((p) => {
    const style = styleFor(p, languages);
    return style && existsSync(p) ? checkFile(p, readFileSync(p, "utf8"), style) : [];
  });
}
