// Factory Wizard: the Electron main process. Runs the agent sessions in Node and shows the UI in its own window, talking over IPC
// instead of a local web server. Ctrl + and Ctrl - zoom the window, Ctrl 0 resets it, since the app has no menu on Windows and Linux. No top-level await: Electron fires ready only after the ESM entry has loaded. Quitting ends every agent process it started. Usage: npm run wizard -- [--repo <path>] [--setup]
// FACTORY_WIZARD_DATA moves the app's data folder (agent logins, saved choices), so tests and portable setups can keep it out of the profile.
// FACTORY_WIZARD_GPU=on lets the window draw with the graphics card (off by default, see frame.ts).
// FACTORY_WIZARD_PAGE opens the window on that page (for example workbench) instead of the last page used.
// Closing the window first tells the UI (window.closing) so it can play its switch-off; it closes when the UI sends window.close, or after QUIT_MS.
// Without --repo it opens the current folder (from a checkout) or the last repo, and shows the Welcome window the first time (welcome.ts).
// --setup (or FACTORY_WIZARD_SETUP=1) opens the setup window (setup-window.ts), which sets up a new factory in a repo, then opens the Wizard on it.
// At start it takes every secret a connector or deploy names out of its own environment, so agents never inherit them. On Mac and Linux the installed app first reads PATH from the login shell (server/start-path.ts).
// It checks GitHub for a newer release once a day (server/updates.ts); FACTORY_WIZARD_UPDATES=off stops it, FACTORY_WIZARD_UPDATE_URL asks another server. The Store build never checks. Update now installs it (server/install.ts).
// While open it re-runs the depends-on check on a linked change's waiting parts when the part they wait on merges (server/merge-watch.ts).
// FACTORY_WIZARD_DEV (set by npm run wizard:dev, wizard/dev.ts) reloads the window when the dev script rebuilds the UI.
// Its first import (server/consoles.ts) hides the console window of every process it starts, so Windows opens no terminals.
import "./server/consoles.ts";
import "./server/start-path.ts";
import { app, dialog, Menu, powerMonitor, powerSaveBlocker, protocol, safeStorage, shell } from "electron";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { execFile } from "node:child_process";
import { Hub } from "./server/hub.ts";
import { registerAgents } from "./server/signin.ts";
import { registerSignOut } from "./server/signout.ts";
import { registerGitHub } from "./server/github.ts";
import { Classifier, ghIn, loadClassify, RepoClassifiers } from "./server/classify.ts";
import { DEFAULT_NIGHT, NightShift, readModes, registerMorning, type NightIssue } from "./server/night.ts";
import { readLogs } from "../src/events/export.ts";
import { IssuePoller } from "./server/poll.ts";
import { EVERY, MergeWatch } from "./server/merge-watch.ts";
import { ghComment } from "./server/changes.ts";
import { TriggerRunner } from "./server/trigger-run.ts";
import { repoJobs } from "./server/jobs.ts";
import { githubAccess, leadClassifier, reviewLoop } from "./server/trigger-deps.ts";
import { registerTriggers } from "./server/triggers-view.ts";
import { registerDeliver } from "./server/deliver.ts";
import { registerNumbers } from "./server/numbers.ts";
import { registerContext } from "./server/context.ts";
import { registerContextEdit } from "./server/context-edit.ts";
import { setMineRoot } from "./server/mine.ts";
import { registerReplay } from "./server/replay.ts";
import { registerModels } from "./server/models.ts";
import { checkSetup, registerSetup } from "./server/setup.ts";
import { AgentChoices, registerChoices, storeCrypt } from "./server/choices.ts";
import { direct, install, readLocks } from "./server/packages.ts";
import { readConfig, Sessions, spawnConnect, type Connect, type DeskConfig } from "./server/sessions.ts";
import { electronCapture, electronPlay } from "./capture.ts";
import { Leads } from "./server/lead.ts";
import { hasConsent, logStatus, openLog, registerNotes, saveConsent } from "./server/log.ts";
import {
  ProjectStore,
  readProject,
  readProjects,
  originRepo,
  registerProjectAgent,
  registerProjectCreate,
  repoStates,
  type Project,
} from "./server/projects.ts";
import { addRecent, startRepo } from "./server/repos.ts";
import { SETUP, welcome } from "./welcome.ts";
import { setupWindow } from "./setup-window.ts";
import { registerCheckouts } from "./server/checkouts.ts";
import { connectorHosts, projectServers, registerProjectConnector, secretNames } from "./server/connectors.ts";
import { registerSignin } from "./server/connector-signin.ts";
import { takeSecrets } from "../src/credentials.ts";
import { Vault } from "./server/keys.ts";
import { AGENT, startProxy } from "./server/proxy.ts";
import { Approvals } from "./server/approvals.ts";
import { Brake, stopThreads } from "./server/stop.ts";
import { serveTools, socketPath } from "./server/bridge.ts";
import { REPORTED, threadReport, ThreadTools } from "./server/tools.ts";
import { randomBytes } from "node:crypto";
import type { Server } from "node:net";
import { stopAll, type AgentCommand } from "./server/runner.ts";
import type { McpServer } from "@agentclientprotocol/sdk";
import { SCHEME } from "./protocol.ts";
import { appPaths } from "./paths.ts";
import { openWindow, serveUi } from "./window.ts";
import { useGpu } from "./frame.ts";
import { registerUpdates, Updates } from "./server/updates.ts";
import { backgroundMode, oneWizard } from "./tray.ts";
import { startInstall } from "./server/install-start.ts";
import pkg from "../package.json" with { type: "json" };

const PATHS = appPaths(import.meta.dirname);

function main(): void {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { repo: { type: "string" }, setup: { type: "boolean" } }, strict: false });
  const flag = typeof values.repo === "string" ? values.repo : undefined;
  const setup = values.setup === true || process.env.FACTORY_WIZARD_SETUP === "1";
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  app.setAppUserModelId("Factory Wizard");
  if (!useGpu(process.env)) app.disableHardwareAcceleration();
  if (!oneWizard()) return app.quit();
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  const hold = () => undefined;
  app.on("window-all-closed", hold);
  void app.whenReady().then(async () => {
    const first = setup ? SETUP : await pickRepo(flag);
    const repo = first === SETUP ? await setupWindow(PATHS).then((r) => r && pickRepo(r)) : first;
    if (repo) start(repo);
    else app.quit();
    app.off("window-all-closed", hold);
  });
}

async function pickRepo(flag: string | undefined): Promise<string | undefined> {
  const file = join(app.getPath("userData"), "repos.json");
  const repo = startRepo(flag, process.cwd(), app.isPackaged, file) ?? (await welcome(PATHS.icon));
  if (repo && repo !== SETUP) addRecent(file, repo);
  return repo;
}

function start(repo: string): void {
  serveUi(PATHS);
  const config = askConsent(repo, readConfig(repo));
  const vault = new Vault(takeSecrets(secretNames(repo)), join(app.getPath("userData"), "connector-keys.json"), safeStorage);
  const log = openLog(repo, config.eventLog, config.research);
  const hostsOf = connectorHosts(repo, vault);
  const proxy = startProxy((name) => (name === AGENT ? (config.agentHosts ?? []) : hostsOf(name)), log);
  let agentEnv: Record<string, string> = {};
  if (config.agentHosts) void proxy.then((p) => (agentEnv = Object.fromEntries(p.env(AGENT).map((e) => [e.name, e.value]))));
  const packages = join(app.getPath("userData"), "agent-packages");
  const locks = readLocks(repo);
  const later = (agent: AgentCommand) => void install([agent], packages, locks);
  const connect: Connect = (agent, cwd) => spawnConnect(direct({ ...agent, env: { ...agent.env, ...agentEnv } }, packages, later, locks), cwd);
  later(config.agents.profiles[config.agents.default]);
  setMineRoot(app.getPath("userData"));
  const checkouts = new ProjectStore(join(app.getPath("userData"), "checkouts.json"));
  const states = (p: Pick<Project, "repos">) => repoStates(p, repo, checkouts.repos());
  const projects = () =>
    readProjects(repo).map(({ name, description, agent, model, repos, threads, connectors }) => ({
      name,
      description,
      agent,
      model,
      repos: states({ repos }),
      threads,
      connectors,
    }));
  const status = logStatus(repo, config.eventLog, config.research);
  const hub: Hub = new Hub(() => ({
    type: "hello",
    data: { repo, sessions: sessions.list(), projects: projects(), origin: originRepo(repo), setup: checkSetup(repo), log: status },
  }));
  const sessions: Sessions = new Sessions(repo, hub, config, connect);
  const approvals = new Approvals(hub);
  const token = randomBytes(24).toString("hex");
  const servers: Server[] = [];
  const toolsByProject = new Map<string, ThreadTools>();
  const toolServer = async (project: Project): Promise<McpServer[]> => {
    const path = socketPath();
    const hosts = await proxy;
    const tools = new ThreadTools(
      sessions,
      project,
      approvals.ask(project.name),
      () => projectServers(repo, readProject(repo, project.name), vault, hosts),
      () => leads.outside(project.name),
      new RepoClassifiers(
        () => states(readProject(repo, project.name)),
        (path) => new Classifier(ghIn(path), loadClassify(path), log),
      ),
      () => states(readProject(repo, project.name)),
      () => brake.stopped(),
    );
    toolsByProject.set(project.name, tools);
    servers.push(await serveTools(path, token, (name, args) => tools.call(name, args)));
    const env = { ELECTRON_RUN_AS_NODE: "1", WIZARD_SOCKET: path, WIZARD_TOKEN: token };
    const args = [PATHS.mcp];
    const wizard = { name: "wizard", command: process.execPath, args, env: Object.entries(env).map(([name, value]) => ({ name, value })) };
    return [wizard, ...projectServers(repo, project, vault, hosts)];
  };
  const leads = new Leads(repo, hub, config, connect, log, toolServer, undefined, states);
  const told = new Map<string, string>();
  sessions.capture = Object.assign(electronCapture, { play: electronPlay });
  sessions.onState = (id, state, reply, title) => {
    if (!REPORTED.includes(state)) return;
    const fresh = told.get(id) !== reply;
    told.set(id, reply);
    for (const [project, tools] of toolsByProject) if (tools.owns(id)) leads.report(project, threadReport(title, state, fresh ? reply : ""), fresh, id);
  };
  sessions.register();
  leads.register();
  const brake = new Brake(repo, hub, () => stopThreads(sessions, approvals), log);
  brake.register();
  const choices = new AgentChoices(join(app.getPath("userData"), "agents.json"), storeCrypt(safeStorage));
  void choices.apply(config.agents);
  registerChoices(hub, choices, config.agents);
  const signing = registerAgents(hub, config.agents, repo, connect, config.checkSeconds);
  registerProjectAgent(hub, repo, () => Object.keys(config.agents.profiles));
  registerProjectCreate(hub, repo);
  registerContext(hub, repo);
  registerContextEdit(hub, repo);
  const folder = (title: string) => dialog.showOpenDialogSync({ title, properties: ["openDirectory", "createDirectory"] })?.[0];
  registerCheckouts(hub, checkouts, (name) => projects().find((p) => p.name === name), {
    checkout: (github) => folder(`Where is ${github} checked out?`),
    parent: (github) => folder(`Clone ${github} into which folder?`),
  });
  registerProjectConnector(hub, repo, log, vault, proxy);
  const browser = process.env.FACTORY_WIZARD_BROWSER;
  const runAsNode = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  registerSignin(hub, repo, log, vault, (url) => (browser ? execFile(process.execPath, [browser, url], { env: runAsNode }) : shell.openExternal(url)));
  registerModels(hub);
  registerGitHub(hub);
  registerNumbers(hub, repo, log);
  registerReplay(hub, repo, log);
  registerSetup(hub, repo);
  registerDeliver(hub, repo, undefined, vault.env);
  registerNotes(hub, log);
  const source = {
    url: process.env.FACTORY_WIZARD_UPDATE_URL,
    env: process.env.FACTORY_WIZARD_UPDATES,
    packaged: app.isPackaged,
    store: process.windowsStore === true || process.env.FACTORY_WIZARD_STORE === "1",
  };
  const updates = new Updates(join(app.getPath("userData"), "updates.json"), pkg.version, source);
  registerUpdates(hub, updates);
  const idle = { seconds: () => powerMonitor.getSystemIdleTime(), onLock: (fn: () => void) => void powerMonitor.on("lock-screen", fn) };
  const stopAgents = async () => {
    approvals.declineAll();
    await Promise.all([sessions.closeAll(), leads.closeAll()]);
  };
  const forget = async () => {
    await choices.signOut(config.agents);
    hub.broadcast({ type: "choices", data: choices.summary() });
  };
  const busy = () =>
    signing() ||
    leads.working() ||
    night.busy() ||
    triggers.busy() ||
    jobs.busy() ||
    sessions.list().some((t) => ["queued", "working", "waiting"].includes(t.state));
  startInstall(hub, updates, busy, source.store);
  registerSignOut(hub, config.signOut ?? { minutes: 30, onLock: true }, idle, busy, stopAgents, forget);
  const gh = ghIn(repo);
  const night = new NightShift(config.night ?? DEFAULT_NIGHT, {
    issues: async () => JSON.parse(await gh(["issue", "list", "--state", "open", "--limit", "50", "--json", "number,title,labels"])) as NightIssue[],
    events: () => readLogs(repo),
    modes: () => readModes(repo),
    readyLabel: loadClassify(repo).verdicts.ready,
    start: (prompt) => sessions.start(prompt),
    answer: (id, request) => sessions.answer(id, request, undefined, "night shift"),
    check: (id) => sessions.check(id),
    verify: (id) => sessions.verify(id),
    cancel: (id) => sessions.cancel(id),
    keepAwake: () =>
      (
        (blocker) => () =>
          powerSaveBlocker.stop(blocker)
      )(powerSaveBlocker.start("prevent-app-suspension")),
    log,
  });
  hub.attach((e) => night.onEvent(e));
  registerMorning(hub, repo);
  const poller = new IssuePoller(gh, IssuePoller.fileFor(repo));
  const triggers = new TriggerRunner({
    ...githubAccess(gh),
    look: () => poller.look(),
    since: () => poller.seen().updated ?? new Date().toISOString(),
    triggers: () => readConfig(repo).triggers ?? [],
    classify: leadClassifier(
      leads,
      () => readProjects(repo)[0]?.name,
      () => readLogs(repo),
    ),
    modes: () => readModes(repo),
    events: () => readLogs(repo),
    stopped: () => brake.stopped(),
    now: () => new Date(),
    start: (prompt) => sessions.start(prompt),
    check: (id) => sessions.check(id),
    verify: (id) => sessions.verify(id),
    openPr: (id) => sessions.openPr(id),
    loop: reviewLoop(sessions, log),
    log,
  });
  hub.attach((e) => triggers.onEvent(e));
  const jobs = repoJobs(repo, () => readConfig(repo).triggers ?? [], vault, proxy, log);
  const runNow = (name: string) => (brake.stopped() ? Promise.reject(new Error("the factory is stopped")) : jobs.runNow(name));
  registerTriggers(hub, repo, () => ({ triggers: readConfig(repo).triggers ?? [], events: readLogs(repo), modes: readModes(repo) }), {
    runNow,
    paused: (n) => jobs.paused(n),
  });
  const nightTick = () => void (brake.stopped() ? undefined : (night.tick(), triggers.tick(), jobs.tick()));
  nightTick();
  setInterval(nightTick, 60_000);
  const merges = new MergeWatch(gh, ghComment);
  setInterval(() => void merges.tick(sessions.list()).catch((err: Error) => hub.broadcast({ type: "error", data: err.message })), EVERY);
  const cleanup = async () => {
    approvals.declineAll();
    for (const server of servers) server.close();
    await Promise.all([sessions.closeAll(), leads.closeAll()]);
  };
  backgroundMode(hub, { icon: PATHS.icon, triggers: () => readConfig(repo).triggers ?? [], open: () => openWindow(hub, PATHS), cleanup });
  app.on("will-quit", () => void stopAll());
}

function askConsent(repo: string, config: DeskConfig): DeskConfig {
  const { participant, study } = config.research;
  if (config.eventLog !== "research" || !participant || hasConsent(repo, config.research)) return config;
  const answer = dialog.showMessageBoxSync({
    type: "question",
    buttons: ["Yes, take part", "No"],
    defaultId: 1,
    cancelId: 1,
    title: "Research study",
    message: `This repo is part of a research study. Can the Wizard mark its event log with your participant code ${participant}?`,
    detail: `The log stays on this machine. You choose later what to export and hand over. Study information: ${study}`,
  });
  if (answer === 0) saveConsent(repo, config.research);
  return config;
}

main();
