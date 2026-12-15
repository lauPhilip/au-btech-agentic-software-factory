// ast-grep detector for the conventions check: finds code by its structure, not its text, such as a call shape or an empty catch, in
// TypeScript, Python, C#, Java and more (https://ast-grep.github.io, MIT). The pattern goes in a temp rule file, so no shell quoting can
// change it. ast-grep runs through npx at a pinned version, so the template needs no new dependency until a rule uses it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";

const AST_GREP = ["-y", "-p", "@ast-grep/cli@0.51.3", "ast-grep"];

export interface AstGrepRule {
  pattern: string;
  lang: string;
}

export function astGrep(rule: AstGrepRule, files: string[], root: string): { file: string; line: number }[] {
  if (files.length === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), "ast-grep-"));
  try {
    const ruleFile = join(dir, "rule.yml");
    writeFileSync(ruleFile, stringify({ id: "convention", language: rule.lang, rule: { pattern: rule.pattern } }));
    const win = process.platform === "win32";
    const args = [...AST_GREP, "scan", "--rule", ruleFile, "--json=compact", ...files];
    let out: string;
    try {
      out = execFileSync(win ? "npx.cmd" : "npx", win ? args.map((a) => JSON.stringify(a)) : args, {
        cwd: root,
        encoding: "utf8",
        shell: win,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      out = (err as { stdout?: string }).stdout ?? "";
      if (!out.trim().startsWith("["))
        throw new Error(
          `ast-grep did not run: ${
            String((err as { stderr?: string }).stderr ?? (err as Error).message)
              .trim()
              .split("\n")[0]
          }`,
        );
    }
    return (JSON.parse(out || "[]") as { file: string; range: { start: { line: number } } }[]).map((m) => ({
      file: m.file.replaceAll("\\", "/"),
      line: m.range.start.line + 1,
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
