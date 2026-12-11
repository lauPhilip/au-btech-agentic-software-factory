// Cards check: every skill, rule and agent profile names an owner, a status (draft, active or retired) and a review_by date that has not passed.
// Skills keep the card under metadata in SKILL.md front matter (Agent Skills spec), rules in front matter, agents under card in factory/wizard.yaml.
// Each skill also has evals/evals.json: a list of test prompts, each with the behaviour we expect.
// A Copier setup copies the template rules with their cards, so an adopter starts green and changes the owner later.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

export interface Card {
  owner?: unknown;
  status?: unknown;
  review_by?: unknown;
}

const STATUS = ["draft", "active", "retired"];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const front = (text: string) => (parse(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)?.[1] ?? "") ?? {}) as Record<string, unknown>;

export function checkCard(card: Card | undefined, source: string, now = today()): Violation[] {
  const c = card ?? {};
  const v = (rule: string, detail: string) => ({ sha: source, rule, detail });
  const date = c.review_by instanceof Date ? c.review_by.toISOString().slice(0, 10) : String(c.review_by ?? "");
  return [
    ...(typeof c.owner === "string" && c.owner.trim() ? [] : [v("card-owner", "name an owner")]),
    ...(STATUS.includes(String(c.status)) ? [] : [v("card-status", `status is one of ${STATUS.join(", ")}`)]),
    ...(!/^\d{4}-\d{2}-\d{2}$/.test(date) ? [v("card-review", "add review_by as a date like 2027-06-11")] : date < now ? [v("card-review", `review_by ${date} has passed; the owner should look at it again`)] : []),
  ];
}

export function checkEvals(text: string | undefined, source: string): Violation[] {
  if (text === undefined) return [{ sha: source, rule: "card-evals", detail: "add evals/evals.json with test prompts for this skill" }];
  let evals: unknown;
  try {
    evals = JSON.parse(text);
  } catch {
    return [{ sha: source, rule: "card-evals", detail: "evals.json is not valid JSON" }];
  }
  const good = (e: { query?: unknown; expected_behavior?: unknown }) => typeof e?.query === "string" && Array.isArray(e.expected_behavior) && e.expected_behavior.length > 0;
  if (!Array.isArray(evals) || evals.length === 0 || !evals.every(good)) return [{ sha: source, rule: "card-evals", detail: "list at least one eval, each with query and expected_behavior" }];
  return [];
}

export function readCardsCheck(root = ".", now = today()): Violation[] {
  const skills = join(root, "skills");
  const rules = join(root, "rules");
  const wizard = join(root, "factory/wizard.yaml");
  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);
  const skillCards = (existsSync(skills) ? readdirSync(skills, { withFileTypes: true }) : [])
    .filter((d) => d.isDirectory() && existsSync(join(skills, d.name, "SKILL.md")))
    .flatMap((d) => {
      const source = `skills/${d.name}/SKILL.md`;
      return [...checkCard(front(read(join(skills, d.name, "SKILL.md")) ?? "").metadata as Card, source, now), ...checkEvals(read(join(skills, d.name, "evals/evals.json")), `skills/${d.name}/evals/evals.json`)];
    });
  const ruleCards = (existsSync(rules) ? readdirSync(rules) : [])
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .flatMap((f) => checkCard(front(read(join(rules, f)) ?? ""), `rules/${f}`, now));
  const agents = (parse(read(wizard) ?? "")?.agents ?? {}) as Record<string, { card?: Card }>;
  const agentCards = Object.entries(agents).flatMap(([name, a]) => checkCard(a?.card, `factory/wizard.yaml agents.${name}`, now));
  return [...skillCards, ...ruleCards, ...agentCards];
}
