// Unit tests for a project's repos: the schema takes a one-line about per repo, and each repo gets a state from where it is checked out on
// this machine (linked, not linked, or read only when it has no factory/ folder). A thread in another repo uses that repo's own config and
// worktrees, a repo with no factory/ folder takes no threads, and the Project tab links, clones and unlinks checkouts. Threads with one change
// name are parts of a change across repos whose pull requests link each other, and duplicate checks stay within one repo. A thread started
// for a station gets that station's agent from stations in factory/wizard.yaml. Also: the Wizard UI folds projects, the lead chat, approval cards and threads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkProject } from "../src/checks/projects.ts";
import { ProjectStore, readProject, repoStates } from "../wizard/server/projects.ts";
import { cloneRepo, registerCheckouts } from "../wizard/server/checkouts.ts";
import { afterRepos, changeName, changeSection, dependsOn, linkParts, tellParts } from "../wizard/server/changes.ts";
import { MergeWatch, WORKFLOW } from "../wizard/server/merge-watch.ts";
import type { DeskEvent } from "../wizard/server/hub.ts";
import { ThreadTools } from "../wizard/server/tools.ts";
import { primer } from "../wizard/server/lead.ts";
import { DEFAULT_CONFIG, readConfig, Sessions } from "../wizard/server/sessions.ts";
import { readStations } from "../wizard/server/config.ts";
import { Hub } from "../wizard/server/hub.ts";
import * as acp from "@agentclientprotocol/sdk";

const schema = JSON.parse(readFileSync(new URL("../factory/project.schema.json", import.meta.url), "utf8"));
const project = (repos: unknown[]) => ({ version: 1, name: "shop", description: "d", repos, threads: { approval: "ask", workspace: "local" } });

test("a repo may carry a short about line for the lead", () => {
  assert.deepEqual(checkProject("shop", project([{ github: "acme/web", main: true, about: "Storefront, TypeScript." }]), true, schema, "p"), []);
  const rules = checkProject("shop", project([{ github: "acme/web", about: "" }]), true, schema, "p").map((v) => v.rule);
  assert.deepEqual(rules, ["project-schema"]);
});

test("the main repo is the one the Wizard opened, others are linked, not linked, or read only", () => {
  const home = mkdtempSync(join(tmpdir(), "home-"));
  const web = mkdtempSync(join(tmpdir(), "web-"));
  const legacy = mkdtempSync(join(tmpdir(), "legacy-"));
  mkdirSync(join(home, "factory"));
  mkdirSync(join(web, "factory"));
  const repos = [
    { github: "acme/home", main: true },
    { github: "acme/web", about: "Storefront." },
    { github: "acme/legacy" },
    { github: "acme/api" },
    { github: "acme/gone" },
  ];
  const paths = { "acme/web": web, "acme/legacy": legacy, "acme/gone": join(tmpdir(), "no-such-checkout-here") };
  const states = repoStates({ repos }, home, paths);
  assert.deepEqual(
    states.map((r) => [r.github, r.state]),
    [
      ["acme/home", "linked"],
      ["acme/web", "linked"],
      ["acme/legacy", "read only"],
      ["acme/api", "not linked"],
      ["acme/gone", "not linked"],
    ],
  );
  assert.deepEqual([states[0].path, states[1].path, states[1].about, states[3].path], [home, web, "Storefront.", undefined]);
  assert.equal(repoStates({ repos: [{ github: "acme/one" }] }, home, {})[0].state, "linked", "a single repo is the main one");
});

function gitRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "repo-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "init", "--allow-empty");
  return dir;
}

test("the lead names the repo, threads there use its own branch prefix, worktrees and checks, and read-only repos take none", async () => {
  const project = [
    "version: 1",
    "name: shop",
    "description: Shop.",
    "repos:",
    "  - { github: acme/home, main: true }",
    "  - { github: acme/web, about: Storefront. }",
    "  - { github: acme/billing }",
    "  - { github: acme/api }",
    "threads: { approval: auto, workspace: local }",
    "",
  ];
  const home = gitRepo({ "factory/wizard.yaml": "agent: claude\n", "factory/projects/shop/project.yaml": project.join("\n") });
  const web = gitRepo({
    "factory/wizard.yaml": `branch_prefix: agents/\nworktrees: .wt\nchecks:\n  - { name: web-lint, run: ${JSON.stringify(`"${process.execPath}" -e ""`)} }\n`,
  });
  const billing = gitRepo({ "README.md": "# Billing\n" });
  const quiet = acp
    .agent({ name: "quiet" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, () => ({ sessionId: "q1" }))
    .onRequest(acp.methods.agent.session.prompt, () => ({ stopReason: "end_turn" as const }));
  const sessions = new Sessions(home, new Hub(() => ({ type: "hello" })), { ...DEFAULT_CONFIG, eventLog: "off" }, () => ({ target: quiet }));
  const shop = readProject(home, "shop");
  const states = () => repoStates(shop, home, { "acme/web": web, "acme/billing": billing });
  const tools = new ThreadTools(
    sessions,
    shop,
    async () => true,
    () => [],
    () => false,
    undefined,
    states,
  );
  const start = (args: Record<string, string>) => tools.call("start_thread", { title: "Fix the footer", task: "Fix it.", ...args });
  assert.match(await start({}), /^not started: say which repo: acme\/home, acme\/web, acme\/billing, acme\/api$/);
  assert.match(await start({ repo: "acme/shop" }), /acme\/shop is not one of this project's repos/);
  assert.match(await start({ repo: "acme/api" }), /not checked out on this computer/);
  assert.match(await start({ repo: "acme/billing" }), /read only; you may read it, not change it/);
  await assert.rejects(sessions.start("Fix billing", undefined, [], undefined, undefined, { repo: billing }), /no factory\/ folder, so it is read only/);
  assert.match(await start({ repo: "acme/web", change: "New Checkout!" }), /not started: a change name uses small letters/);
  const { id } = JSON.parse(await start({ repo: "ACME/web", change: "footer" }));
  assert.deepEqual(
    JSON.parse(await tools.call("list_threads", {})).map((t: { repo: string; change: string }) => [t.repo, t.change]),
    [["acme/web", "footer"]],
  );
  const [thread] = sessions.list();
  assert.match(thread.branch, /^agents\/fix-the-footer/);
  assert.ok(thread.worktree.startsWith(join(web, ".wt")));
  const run = await sessions.check(id);
  assert.deepEqual(
    run.results.map((r) => [r.name, r.ok]),
    [["web-lint", true]],
  );
  await sessions.closeAll();
  const intro = primer(shop, states());
  assert.match(intro, /- acme\/web: linked, at .+\. Storefront\./);
  assert.match(intro, /- acme\/billing: read only/);
  assert.doesNotMatch(primer(shop, states().slice(0, 1)), /## Repos/);
});

test("the Project tab links a picked checkout, clones with gh into a picked folder, and unlinks", async () => {
  const web = gitRepo({ "factory/wizard.yaml": "agent: claude\n" });
  const parent = mkdtempSync(join(tmpdir(), "parent-"));
  const store = new ProjectStore(join(parent, "data", "checkouts.json"));
  const fakeClone = async (_github: string, dest: string) => void mkdirSync(join(dest, ".git"), { recursive: true });
  const hub = new Hub(() => ({ type: "hello" }));
  const seen: DeskEvent[] = [];
  const client = hub.attach((e) => void seen.push(e));
  let picked: string | undefined = web;
  registerCheckouts(hub, store, (name) => ({ name, repos: store.repos() }), { checkout: () => picked, parent: () => parent }, fakeClone);
  const send = async (type: string, github: string) => {
    client.receive(JSON.stringify({ type, data: { project: "shop", github } }));
    await new Promise((r) => setTimeout(r, 20));
  };
  await send("repo.link", "acme/web");
  assert.equal(store.path("acme/web"), web);
  await send("repo.clone", "acme/api");
  assert.equal(store.path("acme/api"), join(parent, "api"));
  await assert.rejects(cloneRepo(store, "acme/api", parent, fakeClone), /already exists; pick it with Link folder/);
  await send("repo.unlink", "acme/web");
  picked = undefined;
  await send("repo.link", "acme/web");
  assert.deepEqual(Object.keys(store.repos()), ["acme/api"]);
  const updates = seen.filter((e) => e.type === "project.created").map((e) => Object.keys((e.data as { repos: object }).repos));
  assert.deepEqual(updates, [["acme/web"], ["acme/web", "acme/api"], ["acme/api"]], "a cancelled pick sends nothing");
  picked = parent;
  await send("repo.link", "acme/web");
  assert.match(String(seen.at(-1)?.data), /is not a git checkout/);
});

test("parts of a linked change list each other, and a new pull request is commented on the parts that have one", async () => {
  assert.deepEqual([changeName(undefined), changeName(" Footer-2 ")], [undefined, "footer-2"]);
  assert.throws(() => changeName("a".repeat(41)), /at most 40/);
  const parts = [
    { repo: "acme/web", branch: "wizard/a", url: "https://github.com/acme/web/pull/3" },
    { repo: "acme/api", branch: "wizard/b" },
  ];
  const body = changeSection("footer", parts);
  assert.match(body, /^## Linked change: footer\n/);
  assert.match(body, /- acme\/web: https:\/\/github.com\/acme\/web\/pull\/3\n- acme\/api: branch wizard\/b, no pull request yet$/);
  assert.match(changeSection("footer", []), /No other parts yet/);
  const comments: [string, string][] = [];
  const told = await tellParts("footer", "acme/home", "https://github.com/acme/home/pull/9", parts, async (url, text) => void comments.push([url, text]));
  assert.deepEqual(told, ["https://github.com/acme/web/pull/3"]);
  assert.match(comments[0][1], /^Linked change footer: the part in acme\/home is https:\/\/github.com\/acme\/home\/pull\/9\./);
});

test("a part waits on the parts named in after: a loop is refused, and its body gets a Depends-On line once they have a pull request", () => {
  const db = { repo: "acme/db", branch: "wizard/d", after: [] };
  const api = { repo: "acme/api", branch: "wizard/a", after: ["acme/db"] };
  assert.equal(afterRepos(undefined, "shop", "acme/web", []), undefined);
  assert.deepEqual(afterRepos([" Acme/API ", "acme/api"], "shop", "acme/web", [db, api]), ["acme/api"]);
  assert.throws(() => afterRepos(["acme/db"], undefined, "acme/web", []), /needs a change name/);
  assert.throws(() => afterRepos("acme/db", "shop", "acme/web", []), /list of repos/);
  assert.throws(() => afterRepos(["acme/web"], "shop", "acme/web", []), /can't wait on itself/);
  assert.throws(() => afterRepos(["acme/api"], "shop", "acme/db", [db, api]), /makes a loop back to acme\/db/);
  const web = { id: "w", name: "acme/web", branch: "wizard/w", change: "shop", after: ["acme/api"] };
  const all = [web, { id: "a", name: "acme/api", branch: "wizard/a", change: "shop" }, { id: "x", name: "acme/x", branch: "b", change: "other" }];
  assert.throws(() => linkParts(web, all), /open the pull request in acme\/api first/);
  assert.throws(() => dependsOn(["acme/gone"], []), /no thread in the change yet/);
  all[1] = { ...all[1], url: "https://github.com/acme/api/pull/4" };
  const { parts, section } = linkParts(web, all);
  assert.deepEqual(
    parts.map((p) => p.repo),
    ["acme/api"],
  );
  assert.match(section!, /Merge order: [^\n]+\n\nDepends-On: https:\/\/github.com\/acme\/api\/pull\/4$/);
  assert.doesNotMatch(linkParts({ ...web, after: undefined }, all).section!, /Depends-On/);
  assert.deepEqual(linkParts({ ...web, change: undefined }, all), { parts: [] });
});

test("when a part that others wait on merges, the merge watch re-runs their depends-on check once and comments why", async () => {
  const calls: string[] = [];
  let merged = false;
  const gh = async (args: string[]) => {
    calls.push(args.join(" "));
    if (args.includes(".merged")) return String(merged && args[1].endsWith("/pulls/1"));
    if (args.includes(".head.sha")) return "abc\n";
    if (args[1].includes("actions/runs?")) return args[1].includes("acme/web") ? "null" : "77\n";
    return "";
  };
  const comments: [string, string][] = [];
  const watch = new MergeWatch(gh, async (url, text) => void comments.push([url, text]));
  const db = { name: "acme/db", change: "shop", url: "https://github.com/acme/db/pull/1" };
  const api = { name: "acme/api", change: "shop", url: "https://github.com/acme/api/pull/2", after: ["acme/db"] };
  const web = { name: "acme/web", change: "shop", url: "https://github.com/acme/web/pull/3", after: ["acme/db"] };
  const other = { name: "acme/x", change: "other", url: "https://github.com/acme/x/pull/4", after: ["acme/db"] };
  assert.deepEqual(await watch.tick([db, api, web, other]), []);
  assert.deepEqual(calls, ["api repos/acme/db/pulls/1 --jq .merged"], "only parts that others wait on are asked about");
  merged = true;
  assert.deepEqual(await watch.tick([db, api, web, other]), [api.url, web.url]);
  assert.ok(calls.includes("api -X POST repos/acme/api/actions/runs/77/rerun"));
  assert.ok(!calls.some((c) => c.includes("acme/web/actions/runs/") && c.includes("POST")));
  assert.match(comments[0][1], /^acme\/db merged \(https:\/\/github.com\/acme\/db\/pull\/1\), so Factory Wizard re-ran the depends-on check\./);
  assert.match(comments[1][1], /found no depends-on run to re-run; push or edit the body/);
  assert.deepEqual(await watch.tick([db, api, web, other]), [], "a merge is acted on once");
  for (const file of ["merge-order.yml", "depends-on.yml.jinja"])
    assert.match(readFileSync(`.github/workflows/${file}`, "utf8"), new RegExp(`^name: ${WORKFLOW}$`, "m"), file);
});

test("stations pick the agent for propose, implement and verify; a thread with no station keeps the project's agent", async () => {
  assert.deepEqual(readStations({ propose: "planner", implement: 3, classify: "x" }), { propose: "planner" });
  const repo = gitRepo({ "factory/wizard.yaml": "agent: claude\nverify_agent: old\nstations: { propose: planner, verify: checker }\n" });
  assert.equal(readConfig(repo).verifyAgent, "checker");
  assert.deepEqual(readConfig(repo).stations, { propose: "planner", verify: "checker" });
  const started: unknown[][] = [];
  const sessions = {
    repo,
    list: () => [],
    duplicate: async () => undefined,
    start: async (...args: unknown[]) => (started.push(args), `t${started.length}`),
  } as unknown as Sessions;
  const project = { ...readProject(".", "factory"), agent: "claude", model: "big", threads: { approval: "auto" as const, workspace: "local" as const } };
  const tools = new ThreadTools(sessions, project);
  await tools.call("start_thread", { title: "Write a proposal", task: "For #1.", station: "propose" });
  await tools.call("start_thread", { title: "Build it", task: "For #1.", station: "implement" });
  await tools.call("start_thread", { title: "Fix a typo", task: "In the readme." });
  assert.deepEqual(
    started.map((a) => [a[1], a[3]]),
    [
      ["planner", undefined],
      ["claude", "big"],
      ["claude", "big"],
    ],
  );
});

test("the Wizard UI folds projects, the lead chat, approval cards and thread states into one state", async () => {
  const { agentLabel, agentReady, reduce, initial, signInText, stateLabel, Store } = await import("../wizard/ui/state.ts");
  const events: DeskEvent[] = [
    {
      type: "hello",
      data: { repo: "/r", projects: [{ name: "factory", description: "d", repos: [], threads: { approval: "ask", workspace: "local" } }], sessions: [] },
    },
    { type: "lead.started", session: "lead-1", data: { project: "factory", agent: "claude", local: false } },
    { type: "lead.prompt", session: "lead-1", data: { text: "Plan the installer" } },
    { type: "lead.agent.update", session: "lead-1", data: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "On it" } } },
    { type: "thread.approval", session: "factory", data: { id: "a1", title: "Add installer", task: "t" } },
    { type: "thread.approved", data: { id: "a1", ok: true } },
    { type: "session.started", session: "t1", data: { branch: "wizard/add-installer-1", prompt: "Add installer\n\nt", agent: "local", local: true } },
    { type: "thread.state", session: "t1", data: { state: "working" } },
    { type: "lead.report", session: "lead-1", data: { text: "Thread t1 is now review." } },
    { type: "lead.agent.stop", session: "lead-1", data: "end_turn" },
  ];
  const state = events.reduce(reduce, initial);
  assert.equal(state.project, "factory");
  assert.equal(state.lead, "lead-1");
  const lead = state.leads["lead-1"];
  assert.deepEqual(
    lead.items.map((i) => i.kind),
    ["message", "message", "approval", "report"],
  );
  assert.equal(lead.state, "idle");
  assert.deepEqual(state.approvals, [{ id: "a1", project: "factory", title: "Add installer", task: "t", answer: true }]);
  assert.equal(state.threads.t1.title, "Add installer");
  assert.equal(state.threads.t1.state, "working");
  assert.deepEqual([agentLabel(lead), agentLabel(state.threads.t1)], ["claude", "local (local model)"]);
  const quiet = [
    { type: "agent.waiting", session: "t1", data: { seconds: 180 } },
    { type: "agent.timeout", session: "t1", data: { minutes: 10 } },
  ];
  assert.equal(stateLabel(reduce(state, quiet[0]).threads.t1), "working, no reply for 3 min");
  assert.equal(stateLabel(reduce(state, { ...quiet[0], data: { seconds: 3 } }).threads.t1), "working, no reply for 3 s");
  const claude = { name: "claude", local: false, state: "authenticated", accounts: ["a@b.dk"], methods: [] };
  const agents = [
    { type: "agents.signin", data: { name: "claude" } },
    { type: "agents", data: [claude] },
    { type: "models", data: { ollama: false, lmstudio: false, models: [] } },
  ].reduce(reduce, state);
  assert.deepEqual([reduce(state, { type: "agents.signin", data: { name: "claude" } }).signingIn, agents.signingIn], ["claude", undefined]);
  assert.equal(signInText(claude), "Signed in as a@b.dk.");
  assert.deepEqual(
    [agentReady(claude), agentReady({ ...claude, state: "unauthenticated" }), agentReady({ ...claude, local: true }, agents.models)],
    [true, false, false],
  );
  assert.equal(reduce(state, { type: "project.agent", data: { name: "factory", agent: "codex" } }).projects[0].agent, "codex");
  assert.deepEqual(
    [signInText({ ...claude, state: "unauthenticated" }), signInText({ ...claude, local: true }, agents.models)],
    ["Not signed in.", "No model server found. Install Ollama from ollama.com."],
  );
  const stopped = quiet.reduce(reduce, state).threads.t1;
  assert.deepEqual([stopped.quiet, stopped.items.at(-1)?.kind], [undefined, "report"]);

  const sent: DeskEvent[] = [];
  let listener: (e: DeskEvent) => void = () => undefined;
  const store = new Store({ send: (e) => void sent.push(e), onEvent: (l) => (listener = l) });
  let renders = 0;
  store.subscribe(() => renders++);
  listener({ type: "hello", data: { repo: "/r" } });
  store.send({ type: "select", session: "t1" });
  store.send({ type: "lead.prompt", session: "lead-1", data: { text: "hi" } });
  assert.equal(store.state.selected, "t1");
  assert.deepEqual(
    sent.map((e) => e.type),
    ["lead.prompt"],
  );
  assert.equal(renders, 2);
});
