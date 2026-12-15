// The security commands of the factory CLI: `factory secrets [range]` (see secrets.ts). Prints one ✓ or ✗ line per check, like
// `factory check`, so the Wizard and CI read them the same way. Exit code 0 passes, 1 means findings, 2 means the check could not run.
import type { Violation } from "../checks/commits.js";
import { checkSecrets } from "./secrets.js";

const ADVICE = {
  secrets: "Rotate each key now. Then rebuild the branch without it: a later commit that deletes the key still pushes it in the history.",
};

function print(name: keyof typeof ADVICE, found: Violation[]): number {
  if (found.length === 0) {
    console.log(`✓ ${name}: no violations`);
    return 0;
  }
  console.error(`✗ ${name}: ${found.length} violation(s)`);
  for (const v of found) console.error(`  ${v.sha.slice(0, 7)} [${v.rule}] ${v.detail}`);
  console.error(`  ${ADVICE[name]}`);
  return 1;
}

export function security(args: string[], root = "."): number {
  const range = args[1] ?? "origin/main..HEAD";
  try {
    return print("secrets", checkSecrets(range, root));
  } catch (err) {
    console.error(`✗ secrets: could not run. ${(err as Error).message.split("\n")[0]}`);
    return 2;
  }
}
