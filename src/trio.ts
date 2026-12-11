// Lethal trio (Simon Willison): an agent that can read private data, read untrusted content and send data out can be tricked by that
// content into leaking the data. Connector tools carry two tags in connector.yaml, private_data and untrusted_input; write and
// irreversible tools count as outward. When a project's connectors cover all three, it needs allow_trio in project.yaml naming a
// decision record that accepts the risk. The Wizard warns before a thread starts; `factory check projects` fails without the record.
import type { Connector } from "./checks/connectors.js";
import type { Violation } from "./checks/commits.js";

export interface Trio {
  private: string[];
  untrusted: string[];
  outward: string[];
}

type Tagged = Pick<Connector, "name" | "tags"> & { tools: Pick<Connector["tools"], "write" | "irreversible"> };

export function lethalTrio(connectors: Tagged[]): Trio | undefined {
  const named = (pick: (c: Tagged) => string[]) => connectors.filter((c) => pick(c).length > 0).map((c) => c.name);
  const trio = {
    private: named((c) => c.tags?.private_data ?? []),
    untrusted: named((c) => c.tags?.untrusted_input ?? []),
    outward: named((c) => [...c.tools.write, ...c.tools.irreversible]),
  };
  return trio.private.length > 0 && trio.untrusted.length > 0 && trio.outward.length > 0 ? trio : undefined;
}

export function trioText(trio: Trio): string {
  return `reads private data (${trio.private.join(", ")}), reads untrusted content (${trio.untrusted.join(", ")}) and writes outward (${trio.outward.join(", ")})`;
}

export function checkTrio(project: { name: string; allow_trio?: string }, connectors: Tagged[], decisions: string[], source: string): Violation[] {
  const trio = lethalTrio(connectors);
  if (!trio) return [];
  if (!project.allow_trio) return [{ sha: source, rule: "project-lethal-trio", detail: `the connectors together ${trioText(trio)}; add allow_trio with a decision record that accepts it, or drop one connector` }];
  if (!decisions.includes(project.allow_trio)) return [{ sha: source, rule: "project-lethal-trio", detail: `allow_trio names ${project.allow_trio}, which is not in factory/decisions/` }];
  return [];
}
