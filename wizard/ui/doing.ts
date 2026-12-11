// Says in plain words what a shell command is doing, for the folded steps line ("Reading verify.ts", "Running tests"), so people
// see the work, not the command. The full command still shows when the steps are opened. Plain functions, no Lit.

const READ = new Set(["cat", "head", "tail", "sed", "awk", "wc", "less", "more", "type", "Get-Content"]);
const SEARCH = new Set(["grep", "rg", "ag", "egrep", "findstr", "Select-String"]);
const LIST = new Set(["ls", "dir", "find", "tree", "Get-ChildItem"]);
const CHANGE = new Set(["mkdir", "cp", "mv", "rm", "touch", "rmdir", "del", "copy", "move"]);
const RUNNERS = new Set(["npm", "npx", "pnpm", "yarn", "node", "tsx", "bun", "deno", "python", "python3", "py", "uv", "pytest", "dotnet", "cargo", "go", "mvn", "gradle", "make"]);

const GIT: [RegExp, string][] = [
  [/^(status|diff|log|show|blame)$/, "Looking at the changes"],
  [/^(add|commit)$/, "Committing the changes"],
  [/^push$/, "Pushing the branch"],
  [/^(pull|fetch|clone)$/, "Getting the latest code"],
  [/^(checkout|switch|branch|worktree)$/, "Switching branch"],
  [/^(rebase|merge|cherry-pick)$/, "Combining branches"],
];

const SCRIPTS: [RegExp, string][] = [
  [/factory.*check|check all/, "Running the factory checks"],
  [/\btest\b|--test|vitest|jest|pytest/, "Running tests"],
  [/\blint\b|eslint/, "Running lint"],
  [/typecheck|\btsc\b/, "Checking types"],
  [/\bbuild\b/, "Building"],
  [/\b(install|ci|add|sync)\b/, "Installing packages"],
];

function file(words: string[]): string | undefined {
  const path = words.slice(1).reverse().find((w) => !w.startsWith("-") && /[/\\]|\.\w+$/.test(w) && !/^\d+(,\d+)?p$/.test(w));
  return path?.replace(/^["']|["']$/g, "").split(/[/\\]/).filter(Boolean).at(-1);
}

function one(part: string): string | undefined {
  const words = part.trim().split(/\s+/).filter((w) => !/^\w+=/.test(w));
  const [cmd = "", sub = ""] = words;
  const name = file(words);
  if (!cmd || cmd === "cd" || cmd === "echo") return undefined;
  if (READ.has(cmd)) return name ? `Reading ${name}` : "Reading files";
  if (SEARCH.has(cmd)) return name ? `Searching ${name}` : "Searching the code";
  if (LIST.has(cmd)) return name ? `Looking through ${name}` : "Looking through the files";
  if (CHANGE.has(cmd)) return name ? `Changing ${name}` : "Changing files";
  if (cmd === "git") return GIT.find(([re]) => re.test(sub))?.[1] ?? "Using git";
  if (cmd === "gh") return sub === "pr" ? (words[2] === "create" ? "Opening the pull request" : "Checking the pull request") : sub === "issue" ? "Checking issues" : "Asking GitHub";
  if (cmd === "curl" || cmd === "wget") return "Reading a web page";
  if (RUNNERS.has(cmd)) return SCRIPTS.find(([re]) => re.test(part))?.[1] ?? "Running a script";
  return undefined;
}

export function doing(command: string): string {
  for (const part of command.split(/&&|\|\||;|\|/)) {
    const said = one(part);
    if (said) return said;
  }
  return "Running a command";
}
