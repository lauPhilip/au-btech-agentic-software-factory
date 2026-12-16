// The security commands of the factory CLI: `factory secrets [range]` (see secrets.ts) and `factory packages [range]` (lockfile.ts, packages.ts). Prints one ✓ or ✗ line per check, like
// `factory check`, so the Wizard and CI read them the same way. Exit code 0 passes, 1 means findings, 2 means the check could not run.
import type { Violation } from "../checks/commits.js";
import { checkSecrets } from "./secrets.js";
import { readSecurity } from "./config.js";
import { newPackages } from "./lockfile.js";
import { checkPackages, webLookup } from "./packages.js";

const ADVICE = {
  secrets: "Rotate each key now. Then rebuild the branch without it: a later commit that deletes the key still pushes it in the history.",
  packages: "Pick another package or version, or add a reviewed allow entry in factory/security.yaml. See rules/security.md.",
};

function print(name: keyof typeof ADVICE, found: Violation[]): number {
  if (found.length === 0) {
    console.log(`✓ ${name}: no violations`);
    return 0;
  }
  console.error(`✗ ${name}: ${found.length} violation(s)`);
  for (const v of found) console.error(`  ${/^[0-9a-f]{40}$/.test(v.sha) ? v.sha.slice(0, 7) : v.sha} [${v.rule}] ${v.detail}`);
  console.error(`  ${ADVICE[name]}`);
  return 1;
}

export async function security(args: string[], root = "."): Promise<number> {
  const name = args[0] === "packages" ? "packages" : "secrets";
  const range = args[1] ?? "origin/main..HEAD";
  try {
    if (name === "secrets") return print(name, checkSecrets(range, root));
    return print(name, await checkPackages(newPackages(range, root), readSecurity(root).packages, webLookup()));
  } catch (err) {
    console.error(`✗ ${name}: could not run. ${(err as Error).message.split("\n")[0]}`);
    return 2;
  }
}
