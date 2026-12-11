// Domain examples for the Propose and Verify stations: picks the topics in domain/ that a task names (by folder name, or the topic in
// rules.md front matter), and lists their examples so the verifier reports each one as met or not met. See src/checks/domain.ts.
import { join } from "node:path";
import { parseExamples, readDomain } from "../../src/checks/domain.ts";

export interface TopicExamples {
  topic: string;
  examples: { case: string; input: string; expected: string; kind: string }[];
}

const front = (rules = "") => /^---\r?\n[\s\S]*?^topic:\s*"?([^"\r\n]+)"?/m.exec(rules)?.[1]?.trim();

export function matchingExamples(repo: string, text: string): TopicExamples[] {
  const words = text.toLowerCase();
  return readDomain(join(repo, "domain"))
    .filter((t) => [t.topic, front(t.rules)].some((name) => name && words.includes(name.toLowerCase())))
    .map((t) => ({ topic: t.topic, examples: parseExamples(t.examples ?? "") }))
    .filter((t) => t.examples.length > 0);
}

export function examplesText(topics: TopicExamples[]): string {
  if (topics.length === 0) return "";
  const rows = topics.flatMap((t) => t.examples.map((e) => `- ${t.topic}/${e.case} (${e.kind}): ${e.input} -> ${e.expected}`));
  return [
    "Domain examples that apply (from domain/, written by the domain expert). Check the change against each one and report it on its own line:",
    "Example: <topic>/<case>: met|not met|not touched <evidence>. A \"never\" example that the change makes possible is a blocker finding.",
    ...rows,
  ].join("\n");
}
