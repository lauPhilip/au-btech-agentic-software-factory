// Factory Wizard: the Electron main process. Runs the agent sessions in Node and shows the UI in its own window, talking over IPC
// instead of a local web server. Ctrl + and Ctrl - zoom the window, Ctrl 0 resets it, since the app has no menu on Windows and Linux. No top-level await: Electron fires ready only after the ESM entry has loaded. Quitting ends every agent process it started. Usage: npm run wizard -- [--repo <path>]
// FACTORY_WIZARD_DATA moves the app's data folder (agent logins, saved choices), so tests and portable setups can keep it out of the profile.
// FACTORY_WIZARD_PAGE opens the window on that page (for example workbench) instead of the last page used.
// Closing the window first tells the UI (window.closing) so it can play its switch-off; it closes when the UI sends window.close, or after QUIT_MS.
// Without --repo it opens the current folder (from a checkout) or the last repo, and shows the Welcome window the first time (welcome.ts).
// At start it takes every secret a connector or deploy names out of its own environment, so agents never inherit them. On Mac and Linux the installed app first reads PATH from the login shell (server/shell-path.ts).
// It checks GitHub for a newer release once a day (server/updates.ts); FACTORY_WIZARD_UPDATES=off stops it, FACTORY_WIZARD_UPDATE_URL asks another server. The Store build never checks.
// While open it re-runs the depends-on check on a linked change's waiting parts when the part they wait on merges (server/merge-watch.ts).
// FACTORY_WIZARD_DEV (set by npm run wizard:dev, wizard/dev.ts) reloads the window when the dev script rebuilds the UI.
// Its first import (server/consoles.ts) hides the console window of every process it starts, so Windows opens no terminals.
import "./server/consoles.ts";
import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, powerSaveBlocker, protocol, safeStorage, shell, type IpcMainEvent, type WebContents } from "electron";
import { join, resolve } from "node:path";
import { watchFile } from "node:fs";
import { parseArgs } from "node:util";
import { Hub, type Client } from "./server/hub.ts";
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
import { fixPath } from "./server/shell-path.ts";
import { AgentChoices, NO_STORE, registerChoices } from "./server/choices.ts";
import { direct, install, readLocks } from "./server/packages.ts";
import { readConfig, Sessions, spawnConnect, type Connect, type DeskConfig } from "./server/sessions.ts";
import { electronCapture, electronPlay } from "./capture.ts";
import { Leads } from "./server/lead.ts";
import { hasConsent, logStatus, openLog, registerNotes, saveConsent } from "./server/log.ts";
import { ProjectStore, readProject, readProjects, originRepo, registerProjectAgent, registerProjectCreate, repoStates, type Project } from "./server/projects.ts";
import { addRecent, startRepo } from "./server/repos.ts";
import { welcome } from "./welcome.ts";
import { registerCheckouts } from "./server/checkouts.ts";
import { connectorHosts, projectServers, registerProjectConnector, secretNames } from "./server/connectors.ts";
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
import { SCHEME, uiResponse } from "./protocol.ts";
import { appPaths } from "./paths.ts";
import { zoomStep } from "./zoom.ts";
import { external } from "./links.ts";
import { windowAction } from "./frame.ts";
import { registerUpdates, Updates } from "./server/updates.ts";
import pkg from "../package.json" with { type: "json" };

const PATHS = appPaths(import.meta.dirname);
const QUIT_MS = 1000;

function serveUi(): void {
  protocol.handle(SCHEME, (request) => uiResponse(PATHS.ui, request.url));
}

function openWindow(hub: Hub): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: "Factory Wizard",
    icon: PATHS.icon,
    backgroundColor: "#3a6b4c",
    titleBarStyle: "hidden",
    webPreferences: { preload: PATHS.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const contents: WebContents = win.webContents;
  if (process.env.FACTORY_WIZARD_DEV) watchFile(PATHS.reloadStamp, { interval: 500 }, () => contents.reload());
  let client: Client | undefined;
  const ready = (event: IpcMainEvent) => {
    if (event.sender !== contents) return;
    client?.detach();
    client = hub.attach((e) => contents.send("wizard:event", e));
  };
  let closing = false;
  const shut = () => {
    closing = true;
    if (!win.isDestroyed()) win.close();
  };
  win.on("close", (event) => {
    if (closing) return;
    event.preventDefault();
    contents.send("wizard:event", { type: "window.closing" });
    setTimeout(shut, QUIT_MS);
  });
  const receive = (event: IpcMainEvent, raw: unknown) => {
    if (event.sender !== contents) return;
    const type = (raw as { type?: string } | undefined)?.type;
    if (type === "window.close") shut();
    else if (!windowAction(win, type)) client?.receive(raw);
  };
  ipcMain.on("wizard:ready", ready);
  ipcMain.on("wizard:send", receive);
  contents.setWindowOpenHandler(({ url }) => {
    if (external(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("before-input-event", (event, input) => {
    const step = zoomStep(input);
    if (step === undefined) return;
    event.preventDefault();
    contents.setZoomLevel(step === 0 ? 0 : Math.min(3, Math.max(-2, contents.getZoomLevel() + step)));
  });
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://`)) event.preventDefault();
  });
  win.on("closed", () => {
    client?.detach();
    ipcMain.off("wizard:ready", ready);
    ipcMain.off("wizard:send", receive);
  });
  const page = process.env.FACTORY_WIZARD_PAGE;
  void win.loadURL(`${SCHEME}://app/index.html${page ? `#${encodeURIComponent(page)}` : ""}`);
}

function main(): void {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { repo: { type: "string" } }, strict: false });
  const flag = typeof values.repo === "string" ? values.repo : undefined;
  fixPath(app.isPackaged);
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  app.setAppUserModelId("Factory Wizard");
  if (process.env.FACTORY_WIZARD_DATA) app.setPath("userData", resolve(process.env.FACTORY_WIZARD_DATA));
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  const hold = () => undefined;
  app.on("window-all-closed", hold);
  void app.whenReady().then(async () => {
    const repo = await pickRepo(flag);
    if (repo) start(repo);
    else app.quit();
    app.off("window-all-closed", hold);
  });
}

async function pickRepo(flag: string | undefined): Promise<string | undefined> {
  const file = join(app.getPath("userData"), "repos.json");
  const repo = startRepo(flag, process.cwd(), app.isPackaged, file) ?? (await welcome(PATHS.icon));
  if (repo) addRecent(file, repo);
  return repo;
}

function start(repo: string): void {
  serveUi();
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
  const projects = () => readProjects(repo).map(({ name, description, agent, model, repos, threads, connectors }) => ({ name, description, agent, model, repos: states({ repos }), threads, connectors }));
  const status = logStatus(repo, config.eventLog, config.research);
  const hub: Hub = new Hub(() => ({ type: "hello", data: { repo, sessions: sessions.list(), projects: projects(), origin: originRepo(repo), setup: checkSetup(repo), log: status } }));
  const sessions: Sessions = new Sessions(repo, hub, config, connect);
  const approvals = new Approvals(hub);
  const token = randomBytes(24).toString("hex");
  const servers: Server[] = [];
  const toolsByProject = new Map<string, ThreadTools>();
  const toolServer = async (project: Project): Promise<McpServer[]> => {
    const path = socketPath();
    const hosts = await proxy;
    const tools = new ThreadTools(sessions, project, approvals.ask(project.name), () => projectServers(repo, readProject(repo, project.name), vault, hosts), () => leads.outside(project.name), new RepoClassifiers(() => states(readProject(repo, project.name)), (path) => new Classifier(ghIn(path), loadClassify(path), log)), () => states(readProject(repo, project.name)), () => brake.stopped());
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
  const choices = new AgentChoices(join(app.getPath("userData"), "agents.json"), {
    encrypt: (text) => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error(NO_STORE);
      return safeStorage.encryptString(text).toString("base64");
    },
    decrypt: (text) => safeStorage.decryptString(Buffer.from(text, "base64")),
  });
  choices.apply(config.agents);
  registerChoices(hub, choices, config.agents);
  registerAgents(hub, config.agents, repo, connect, config.checkSeconds);
  registerProjectAgent(hub, repo, () => Object.keys(config.agents.profiles));
  registerProjectCreate(hub, repo);
  registerContext(hub, repo);
  registerContextEdit(hub, repo);
  const folder = (title: string) => dialog.showOpenDialogSync({ title, properties: ["openDirectory", "createDirectory"] })?.[0];
  registerCheckouts(hub, checkouts, (name) => projects().find((p) => p.name === name), {
    checkout: (github) => folder(`Where is ${github} checked out?`),
    parent: (github) => folder(`Clone ${github} into which folder?`),
  });
  registerProjectConnector(hub, repo, log, vault);
  registerModels(hub);
  registerGitHub(hub);
  registerNumbers(hub, repo, log);
  registerReplay(hub, repo, log);
  registerSetup(hub, repo);
  registerDeliver(hub, repo, undefined, vault.env);
  registerNotes(hub, log);
  const source = { url: process.env.FACTORY_WIZARD_UPDATE_URL, env: process.env.FACTORY_WIZARD_UPDATES, packaged: app.isPackaged, store: process.windowsStore === true || process.env.FACTORY_WIZARD_STORE === "1" };
  registerUpdates(hub, new Updates(join(app.getPath("userData"), "updates.json"), pkg.version, source));
  const idle = { seconds: () => powerMonitor.getSystemIdleTime(), onLock: (fn: () => void) => void powerMonitor.on("lock-screen", fn) };
  const stopAgents = async () => {
    approvals.declineAll();
    await Promise.all([sessions.closeAll(), leads.closeAll()]);
  };
  const forget = () => {
    choices.signOut(config.agents);
    hub.broadcast({ type: "choices", data: choices.summary() });
  };
  const busy = () => leads.working() || night.busy() || triggers.busy() || jobs.busy() || sessions.list().some((t) => ["queued", "working", "waiting"].includes(t.state));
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
    keepAwake: () => ((blocker) => () => powerSaveBlocker.stop(blocker))(powerSaveBlocker.start("prevent-app-suspension")),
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
    classify: leadClassifier(leads, () => readProjects(repo)[0]?.name, () => readLogs(repo)),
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
  registerTriggers(hub, repo, () => ({ triggers: readConfig(repo).triggers ?? [], events: readLogs(repo), modes: readModes(repo) }), { runNow, paused: (n) => jobs.paused(n) });
  const nightTick = () => void (brake.stopped() ? undefined : (night.tick(), triggers.tick(), jobs.tick()));
  nightTick();
  setInterval(nightTick, 60_000);
  const merges = new MergeWatch(gh, ghComment);
  setInterval(() => void merges.tick(sessions.list()).catch((err: Error) => hub.broadcast({ type: "error", data: err.message })), EVERY);
  openWindow(hub);
  app.on("window-all-closed", () => {
    approvals.declineAll();
    for (const server of servers) server.close();
    void Promise.all([sessions.closeAll(), leads.closeAll()]).finally(() => app.quit());
  });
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
