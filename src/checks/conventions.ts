// Conventions check: project rules no general linter knows, written in factory/conventions.yaml instead of code. A rule picks files by a
// regex on the path, then a detector: regex (a pattern in a line) or path (any change to such a file). The finding carries the rule's
// message and the first lines of the doc section it cites, so the agent gets the fix in the same turn. The format follows rulecast
// (https://github.com/syv-ai/rulecast, MIT) closely, so a team on Linux or macOS can move to it later.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

const CONVENTIONS_FILE = "factory/conventions.yaml";

export interface Convention {
  id: string;
  files: string;
  detect: { regex?: { pattern: string; flags?: string }; path?: Record<string, never> | null };
  message: string;
  context?: string[];
}

export function readConventions(root = "."): { rules: Convention[]; violations: Violation[] } {
  const path = join(root, CONVENTIONS_FILE);
  if (!existsSync(path)) return { rules: [], violations: [] };
  const bad = (detail: string, where = CONVENTIONS_FILE) => ({ sha: where, rule: "conventions-config", detail });
  let doc: { rules?: unknown };
  try {
    doc = (parse(readFileSync(path, "utf8")) ?? {}) as { rules?: unknown };
  } catch (err) {
    return { rules: [], violations: [bad((err as Error).message.split("\n")[0])] };
  }
  if (!Array.isArray(doc.rules ?? [])) return { rules: [], violations: [bad("rules is a list")] };
  const rules: Convention[] = [];
  const violations: Violation[] = [];
  for (const [i, r] of ((doc.rules ?? []) as Partial<Convention>[]).entries()) {
    const where = `${CONVENTIONS_FILE} ${r?.id ?? `#${i + 1}`}`;
    const errs = [
      ...(typeof r?.id === "string" && r.id ? [] : ["add an id"]),
      ...(typeof r?.message === "string" && r.message ? [] : ["add a message"]),
      ...(r?.detect && ("regex" in r.detect || "path" in r.detect) ? [] : ["detect needs regex or path"]),
      ...(r?.detect?.regex && typeof r.detect.regex.pattern !== "string" ? ["regex needs a pattern"] : []),
    ];
    for (const re of [r?.files ?? ".*", r?.detect?.regex?.pattern].filter((x) => typeof x === "string")) {
      try {
        new RegExp(re as string, "u");
      } catch {
        errs.push(`${re} is not a valid regex`);
      }
    }
    if (errs.length) violations.push(...errs.map((e) => bad(e, where)));
    else rules.push({ ...(r as Convention), files: r!.files ?? ".*" });
  }
  return { rules, violations };
}

export function contextOf(root: string, ref: string): string {
  const [file, anchor] = ref.replace(/^@/, "").split("#");
  const path = join(root, file);
  if (!existsSync(path)) return "";
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const slug = (h: string) => h.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  const start = anchor ? lines.findIndex((l) => /^#+\s/.test(l) && slug(l.replace(/^#+\s*/, "")) === anchor) : -1;
  const body = lines.slice(start + 1).filter((l) => l.trim() && !/^(#|---|\||```)/.test(l));
  return body.slice(0, 2).join(" ").slice(0, 240);
}

export function checkConventions(rules: Convention[], files: { path: string; text?: string }[], root = "."): Violation[] {
  return rules.flatMap((r) => {
    const pick = new RegExp(r.files, "u");
    const see = (r.context ?? []).map((c) => ` See ${c.replace(/^@/, "")}: ${contextOf(root, c)}`.trimEnd()).join("");
    return files.filter((f) => pick.test(f.path)).flatMap((f) => {
      if (r.detect.regex) {
        const re = new RegExp(r.detect.regex.pattern, r.detect.regex.flags ?? "u");
        return (f.text ?? "").split(/\r?\n/).flatMap((line, i) => (re.test(line) ? [{ sha: `${f.path}:${i + 1}`, rule: r.id, detail: `${r.message}${see}` }] : []));
      }
      return [{ sha: f.path, rule: r.id, detail: `${r.message}${see}` }];
    });
  });
}

export function readConventionsCheck(changed: string[], root = "."): Violation[] {
  const { rules, violations } = readConventions(root);
  const files = changed.map((path) => ({ path, text: existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined }));
  return [...violations, ...checkConventions(rules, files, root)];
}
