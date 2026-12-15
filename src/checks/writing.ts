// Writing check from rules/writing.md: changed Markdown files must read as plain English. It scores each file's prose (code, tables,
// headings and link targets left out) with Flesch Reading Ease and flags a file under 60, and flags any new or changed sentence over 20 words.
// A Copier setup or update (it changes .copier-answers.yml) is skipped: its Markdown is the template's text, not the adopter's.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { COPIER_ANSWERS, type Violation } from "./commits.js";

const MIN_EASE = 60;
const MAX_WORDS = 20;
const SKIP = /(^|\/)(CHANGELOG|LICENSE|CODE_OF_CONDUCT)\.md$|^specs\/|^node_modules\//;

function dropComments(text: string): string {
  const parts = text.split("<!--");
  return [parts[0], ...parts.slice(1).map((p) => (p.includes("-->") ? p.slice(p.indexOf("-->") + 3) : ""))].join("");
}

export function prose(markdown: string): string[] {
  const text = dropComments(markdown)
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "")
    .replace(/`[^`]*`/g, "Code")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "link");
  const lines = text.split("\n").filter((l) => l.trim() && !/^\s*(#|\||<|>?\s*$)/.test(l));
  const blocks = lines.map((l) =>
    l
      .replace(/^\s*([-*+]|\d+\.)\s+/, "")
      .replace(/[*_]/g, "")
      .trim(),
  );
  return blocks
    .flatMap((b) => b.split(/(?<=[.!?:])\s+(?=[A-Z0-9"(])/))
    .map((s) => s.trim())
    .filter((s) => /[a-z]/i.test(s));
}

function words(sentence: string): string[] {
  return sentence.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w));
}

export function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length <= 3) return 1;
  const groups = w
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

export function ease(sentences: string[]): number {
  const all = sentences.map(words);
  const count = all.reduce((n, w) => n + w.length, 0);
  if (count === 0) return 100;
  const syll = all.flat().reduce((n, w) => n + syllables(w), 0);
  return Math.round(206.835 - 1.015 * (count / sentences.length) - 84.6 * (syll / count));
}

function checkWriting(file: string, markdown: string, added: string = markdown): Violation[] {
  const score = ease(prose(markdown));
  const found: Violation[] = [];
  if (score < MIN_EASE)
    found.push({ sha: file, rule: "reading-ease", detail: `Flesch Reading Ease is ${score}; aim for ${MIN_EASE} or more with shorter sentences and words` });
  for (const s of prose(added)) {
    const n = words(s).length;
    if (n > MAX_WORDS) found.push({ sha: file, rule: "sentence-length", detail: `${n} words, max ${MAX_WORDS}: "${s.slice(0, 60)}…"` });
  }
  return found;
}

function addedLines(file: string, range: string): string {
  const base = range.includes("..") ? range.replace(/\.{2,3}/, "...") : `${range}...HEAD`;
  const diff = execFileSync("git", ["diff", "-U0", base, "--", file], { encoding: "utf8" });
  return diff
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1))
    .join("\n");
}

export function checkWritingFiles(files: string[], range: string): Violation[] {
  if (files.includes(COPIER_ANSWERS)) return [];
  return files
    .filter((f) => f.endsWith(".md") && !SKIP.test(f) && existsSync(f))
    .flatMap((f) => checkWriting(f, readFileSync(f, "utf8"), addedLines(f, range)));
}
