// `factory init`: fills in the Copier answers after an adopter copies the template. Sets the owner in .github/CODEOWNERS and on every zone in
// factory/autonomy.yaml, and default_mode to the starting mode. Copier can't template these files, because this repo runs on them as they are.
// It also trims the checks in factory/wizard.yaml to npm scripts the adopter's package.json has, since ours (lint, typecheck, architecture)
// would fail every first thread; the test check loses our tsx inner loop (related, tests), so it runs the adopter's own npm test.
// Our own zones (tooling, wizard) go, and each top folder of the adopter's code gets a manual zone, so their code never starts in auto.
// The agent cards in factory/wizard.yaml get the Copier owner too, and factory/health/tools.yaml gets the dead-code tools for the stack (recipes.ts).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, parseDocument, YAMLMap, YAMLSeq } from "yaml";
import { writeTools } from "./health/recipes.js";

export interface Answers {
  owner: string;
  mode: "manual" | "auto";
}

export function readAnswers(dir: string): Answers | string {
  const path = join(dir, ".copier-answers.yml");
  if (!existsSync(path)) return "no .copier-answers.yml here; copy the template with Copier first";
  const answers = parse(readFileSync(path, "utf8")) ?? {};
  if (typeof answers.owner !== "string" || !answers.owner.startsWith("@")) return "owner in .copier-answers.yml must start with @";
  const mode = answers.starting_mode ?? "manual";
  if (mode !== "manual" && mode !== "auto") return "starting_mode in .copier-answers.yml must be manual or auto";
  return { owner: answers.owner, mode };
}

function keepEol(text: string, change: (lf: string) => string): string {
  const out = change(text.replace(/\r\n/g, "\n"));
  return text.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
}

export function setCodeowners(text: string, owner: string): string {
  return keepEol(text, (lf) =>
    lf
      .split("\n")
      .map((line) => (line.trim() === "" || line.trimStart().startsWith("#") ? line : `${line.trim().split(/\s+/)[0].padEnd(20)} ${owner}`))
      .join("\n"),
  );
}

const OURS = new Set(["tooling", "wizard"]);
const FACTORY = new Set(["rules", "skills", "factory", "specs", "docs", "domain", "integrations", "node_modules"]);

export function codeFolders(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !FACTORY.has(e.name))
    .map((e) => e.name)
    .sort();
}

export function setAutonomy(text: string, answers: Answers, folders: string[] = []): string {
  return keepEol(text, (lf) => setAutonomyLf(lf, answers, folders));
}

function setAutonomyLf(text: string, answers: Answers, folders: string[]): string {
  const doc = parseDocument(text);
  doc.set("default_mode", answers.mode);
  doc.delete("default_level");
  const zones = doc.get("zones");
  if (zones instanceof YAMLSeq) {
    zones.items = zones.items.filter((z) => !(z instanceof YAMLMap && OURS.has(String(z.get("name")))));
    const names = new Set(zones.items.map((z) => (z instanceof YAMLMap ? String(z.get("name")) : "")));
    const added = folders
      .filter((f) => !names.has(f))
      .map((f) => doc.createNode({ name: f, paths: [`${f}/**`], mode: answers.mode, owner: answers.owner, gates: ["ci", "human-review"] }));
    zones.items.unshift(...added);
    for (const zone of zones.items) if (zone instanceof YAMLMap) zone.set("owner", answers.owner);
  }
  return doc.toString({ flowCollectionPadding: false, lineWidth: 0 });
}

export function setCardOwners(text: string, owner: string): string {
  return keepEol(text, (lf) => {
    const doc = parseDocument(lf);
    const agents = doc.get("agents");
    if (!(agents instanceof YAMLMap)) return lf;
    for (const pair of agents.items) {
      const card = pair.value instanceof YAMLMap ? pair.value.get("card") : undefined;
      if (card instanceof YAMLMap) card.set("owner", owner);
    }
    return doc.toString({ flowCollectionPadding: false, lineWidth: 0 });
  });
}

const NPM = /^npm\s+(?:test|run\s+(?:-s\s+)?(\S+))/;

export function scriptOf(run: string): string | undefined {
  const m = NPM.exec(run.trim());
  return m ? (m[1] ?? "test") : undefined;
}

export function readScripts(dir: string): Set<string> {
  const path = join(dir, "package.json");
  if (!existsSync(path)) return new Set();
  const scripts = (JSON.parse(readFileSync(path, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
  return new Set(Object.keys(scripts));
}

export function setChecks(text: string, scripts: Set<string>): string {
  return keepEol(text, (lf) => {
    const doc = parseDocument(lf);
    const checks = doc.get("checks");
    if (!(checks instanceof YAMLSeq)) return lf;
    checks.items = checks.items.filter((item) => {
      if (!(item instanceof YAMLMap)) return true;
      const run = item.get("run");
      const script = typeof run === "string" ? scriptOf(run) : undefined;
      if (script === undefined) return true;
      if (!scripts.has(script)) return false;
      item.delete("related");
      item.delete("tests");
      return true;
    });
    return doc.toString({ flowCollectionPadding: false, lineWidth: 0 });
  });
}

export function initFactory(dir: string): string[] | string {
  const answers = readAnswers(dir);
  if (typeof answers === "string") return answers;
  const changed: string[] = [];
  const update = (file: string, change: (text: string) => string) => {
    const path = join(dir, file);
    if (!existsSync(path)) return;
    const before = readFileSync(path, "utf8");
    const after = change(before);
    if (after !== before) {
      writeFileSync(path, after);
      changed.push(file);
    }
  };
  update(".github/CODEOWNERS", (text) => setCodeowners(text, answers.owner));
  update("factory/autonomy.yaml", (text) => setAutonomy(text, answers, codeFolders(dir)));
  update("factory/wizard.yaml", (text) => setCardOwners(setChecks(text, readScripts(dir)), answers.owner));
  const tools = writeTools(dir);
  return tools ? [...changed, tools] : changed;
}
