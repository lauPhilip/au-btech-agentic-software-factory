// The setup page's side in the main process (the Electron window is in wizard/setup-window.ts): step 1 lists the tools setup needs
// (setup.ts SETUP_TOOLS) and the GitHub sign-in, with Install, Sign in and Repair (tool-install.ts), first, since a clean PC has no git
// or gh; step 2 picks a folder, or clones a GitHub repo into a folder you pick, and says whether it can be set up (a git repo with no
// unsaved changes and no factory/ yet) and which GitHub repo it comes from, with a project name and the extra hosts its build needs
// (setup-project.ts); step 3 fills in the owner from your gh account (setup.whoami).
// Commands go through the Run function of src/setup/steps.ts, so tests pass fakes. Clone uses gh, which is already signed in or asks to.
import { basename, join } from "node:path";
import type { Hub } from "./hub.ts";
import { checkTools, SETUP_TOOLS, signInItem } from "./setup.ts";
import { registerInstall } from "./tool-install.ts";
import { originRepo } from "./projects.ts";
import type { Open } from "./github.ts";
import { hostHints, projectName } from "./setup-project.ts";
import { folderProblem, type Run } from "../../src/setup/steps.ts";

export interface Folder {
  path: string;
  problem?: string;
  github?: string;
  name?: string;
  hosts?: string[];
}

export interface FlowDeps {
  pick: () => Promise<string | undefined>;
  run: Run;
  open: Open;
  env?: NodeJS.ProcessEnv;
}

async function readFolder(path: string, run: Run): Promise<Folder> {
  const problem = await folderProblem(path, run);
  if (problem) return { path, problem };
  const github = originRepo(path);
  return { path, ...(github ? { github } : {}), name: projectName(path), hosts: hostHints(path) };
}

export function cloneTarget(github: string, parent: string): string | undefined {
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(github)) return undefined;
  return join(parent, basename(github));
}

export function registerSetupFlow(hub: Hub, deps: FlowDeps): void {
  const tools = () => [...checkTools(deps.env, process.platform, SETUP_TOOLS), ...signInItem(deps.env)];
  hub.on("setup.get", (_e, reply) => reply({ type: "setup", data: tools() }));
  registerInstall(hub, tools, deps.open);
  hub.on("setup.pick", (_e, reply) => {
    void deps.pick().then(async (path) => path && reply({ type: "setup.folder", data: await readFolder(path, deps.run) }));
  });
  hub.on("setup.whoami", (_e, reply) => {
    void deps.run("gh", ["api", "user", "--jq", ".login"], ".").then((r) => r.code === 0 && reply({ type: "setup.whoami", data: `@${r.out.trim()}` }));
  });
  hub.on("setup.clone", (e, reply) => {
    const github = String((e.data as { github?: string } | undefined)?.github ?? "").trim();
    if (!cloneTarget(github, ".")) return reply({ type: "error", data: "Write the repo as owner/name, as on GitHub." });
    void deps.pick().then(async (parent) => {
      if (!parent) return;
      const dest = cloneTarget(github, parent)!;
      reply({ type: "setup.cloning", data: dest });
      const r = await deps.run("gh", ["repo", "clone", github, dest], parent);
      if (r.code !== 0) return reply({ type: "error", data: `Could not clone ${github}: ${r.out.trim().split("\n").at(-1) ?? ""}` });
      reply({ type: "setup.folder", data: await readFolder(dest, deps.run) });
    });
  });
}
