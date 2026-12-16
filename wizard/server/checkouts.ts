// Links a project's repos to checkouts on this machine from the Project page: pick a folder that is a git checkout, clone the repo with
// `gh repo clone` into a folder the person picks, or unlink it. Paths stay in the Wizard's own data folder, never in the repo.
// After each change the project goes out again with fresh repo states, so the tab and the lead see them.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Hub } from "./hub.ts";
import type { ProjectStore } from "./projects.ts";

export type Clone = (github: string, dest: string) => Promise<void>;

const ghClone: Clone = (github, dest) =>
  new Promise((resolve, reject) =>
    execFile("gh", ["repo", "clone", github, dest], { shell: process.platform === "win32" }, (err, _out, stderr) =>
      err ? reject(new Error(`could not clone ${github}: ${String(stderr).trim().split("\n")[0] || err.message}`)) : resolve(),
    ),
  );

export interface Pickers {
  checkout: (github: string) => string | undefined;
  parent: (github: string) => string | undefined;
}

export async function cloneRepo(store: ProjectStore, github: string, parent: string, clone: Clone = ghClone): Promise<string> {
  const dest = join(parent, github.split("/")[1]);
  if (existsSync(dest)) throw new Error(`${dest} already exists; pick it with Link folder instead`);
  await clone(github, dest);
  store.link(github, dest);
  return dest;
}

export function registerCheckouts(hub: Hub, store: ProjectStore, project: (name: string) => unknown, pick: Pickers, clone: Clone = ghClone): void {
  const field = (data: unknown, key: string) => String((data as Record<string, unknown> | undefined)?.[key] ?? "");
  const on = (type: string, work: (name: string, github: string) => Promise<boolean> | boolean) =>
    hub.on(
      type,
      (e, reply) =>
        void Promise.resolve()
          .then(() => work(field(e.data, "project"), field(e.data, "github")))
          .then((changed) => changed && hub.broadcast({ type: "project.created", data: project(field(e.data, "project")) }))
          .catch((err: Error) => reply({ type: "error", data: err.message })),
    );
  on("repo.link", (_name, github) => {
    const path = pick.checkout(github);
    if (!path) return false;
    store.link(github, path);
    return true;
  });
  on("repo.clone", async (_name, github) => {
    const parent = pick.parent(github);
    if (!parent) return false;
    await cloneRepo(store, github, parent, clone);
    return true;
  });
  on("repo.unlink", (_name, github) => (store.unlink(github), true));
}
