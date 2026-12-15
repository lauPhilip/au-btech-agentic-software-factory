// New and changed functions in a change, for the Verify station's duplicate hunt: reads the added lines of `git diff base commit` and
// picks out function, arrow function, method and def names in TypeScript, JavaScript, Python, C# and Java. Test files are left out.
// It is a cheap list for the agent to search from, not a parser: a missed name only means a smaller hunt.
import { execFileSync } from "node:child_process";

export interface NewFunction {
  file: string;
  line: number;
  name: string;
}

const NOT_NAMES = new Set(["if", "for", "while", "switch", "catch", "function", "return", "constructor", "super", "new", "await", "typeof"]);
const TEST_FILE = /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.\w+$|_test\.py$/;
const CODE_FILE = /\.(ts|tsx|mts|js|jsx|mjs|py|cs|java|kt|go)$/;
const PATTERNS = [
  /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*[(<]/,
  /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/,
  /^\s*(?:async\s+)?def\s+(\w+)\s*\(/,
  /^\s*(?:public|private|protected|internal)\s+(?:(?:static|async|override|virtual|abstract|final)\s+)*[\w<>[\],.?]+\s+(\w+)\s*\(/,
  /^\s*(?:(?:public|private|protected|static|async|override)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[^{=]+)?\{\s*$/,
];

export function functionsIn(diff: string, max = 30): NewFunction[] {
  const found: NewFunction[] = [];
  let file = "";
  let line = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) file = raw.replace(/^\+\+\+ (b\/)?/, "").trim();
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(raw);
    if (hunk) line = Number(hunk[1]) - 1;
    if (!raw.startsWith("+") || raw.startsWith("+++")) continue;
    line++;
    if (!CODE_FILE.test(file) || TEST_FILE.test(file)) continue;
    const name = PATTERNS.map((p) => p.exec(raw.slice(1))?.[1]).find((n) => n && !NOT_NAMES.has(n));
    if (name && !found.some((f) => f.file === file && f.name === name)) found.push({ file, line, name });
  }
  return found.slice(0, max);
}

export function changedFunctions(repo: string, base: string, commit: string): NewFunction[] {
  try {
    return functionsIn(execFileSync("git", ["-C", repo, "diff", "-U0", "--no-color", base, commit], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }));
  } catch {
    return [];
  }
}
