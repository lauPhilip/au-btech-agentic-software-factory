// Factory Wizard UI types: the events from the main process and the views the UI keeps for projects, the lead chat and each thread.
import type { PermissionOption, PlanEntry, ToolKind } from "@agentclientprotocol/sdk";

export interface DeskEvent {
  type: string;
  session?: string;
  data?: unknown;
}

export type Item =
  | { kind: "report"; text: string; thread?: string }
  | { kind: "approval"; id: string }
  | { kind: "message"; role: "user" | "agent" | "thought"; text: string }
  | { kind: "tool"; id: string; title: string; tool?: ToolKind; status: string; output: string; paths: string[] }
  | { kind: "permission"; id: string; title: string; ask: string; why: string; reason: string; options: PermissionOption[]; answer?: string; auto: boolean };

export interface FileChange {
  path: string;
  status: "added" | "modified" | "deleted";
  zone: string;
  mode: string;
  committed: boolean;
  oldText: string;
  newText: string;
}

export interface Checks {
  ok: boolean;
  commit?: string;
  clean?: boolean;
  stale?: boolean;
  scope?: "full" | "related";
  output?: string;
  results: { name: string; ok: boolean; details: string[] }[];
}

export interface Proposal {
  path: string;
  status: string;
  text: string;
}

interface Zone {
  name: string;
  paths: string[];
  mode?: string;
  closed?: boolean;
  owner: string;
  legacy?: boolean;
  gates: string[];
}

export interface Connector {
  name: string;
  description: string;
  owner: string;
  environment: string;
  status: "draft" | "reviewed";
  hosts: string[];
  tools: Record<"read" | "write" | "irreversible" | "deny", string[]>;
  tags?: { private_data?: string[]; untrusted_input?: string[] };
  settings?: Record<string, ConnectField>;
  keys?: Record<string, ConnectField>;
  signin?: { port: number };
  check?: string;
  added: boolean;
}

export interface ConnectField {
  label: string;
  help?: string;
  default?: string;
}

export type ConnectorKeys = Record<string, { settings: Record<string, string>; keys: string[] }>;

export interface FactoryView {
  autonomy: { default_mode?: string; sensitive_commands?: string[]; zones: Zone[] } | null;
  connectors: Connector[];
}

export type ThreadState = "queued" | "working" | "waiting" | "review" | "blocked" | "idle" | "done" | "stopped";

export interface Finding {
  severity: string;
  category: string;
  file: string;
  line?: number;
  message: string;
  fix?: string;
}

export interface ConversationView {
  id: string;
  title: string;
  branch: string;
  prompt: string;
  state: ThreadState;
  pending: number;
  items: Item[];
  plan: PlanEntry[];
  files?: FileChange[];
  proposals?: Proposal[];
  checks?: Checks;
  prUrl?: string;
  verdict?: { commit: string; verdict?: string; verifier: string; findings?: Finding[] };
  proof?: ProofView;
  shots?: { commit: string; errors: string[]; shots: { side: string; page: string; width: number; src: string; console: string[] }[] };
  gap?: string;
  agent?: string;
  local?: boolean;
  quiet?: number;
  usage?: Usage;
  budget?: { minutes: number; tokens: number };
  error?: string;
}

export interface Usage {
  seconds: number;
  tokens: number;
  turns: number;
  cost?: { amount: number; currency: string };
}

export interface ProjectView {
  name: string;
  description: string;
  agent?: string;
  model?: string;
  repos: { github: string; main?: boolean; about?: string; state?: "linked" | "not linked" | "read only" }[];
  threads: { approval: "ask" | "auto"; workspace: "local" | "cloud"; max_parallel?: number };
  connectors?: string[];
  allow_trio?: string;
}

export interface ContextView {
  project: string;
  hash: string;
  total: number;
  cap: number;
  fileCap: number;
  review_by?: string;
  items: { kind: "brief" | "note" | "file" | "mine"; name: string; size: number; text: string }[];
  problems: string[];
}

export interface ApprovalCard {
  id: string;
  project: string;
  title: string;
  task: string;
  answer?: boolean;
}

export interface AgentStatusView {
  name: string;
  local: boolean;
  state: string;
  accounts: string[];
  methods: { id: string; name: string; description: string; terminal: boolean }[];
  error?: string;
  key?: boolean;
  model?: boolean;
  default?: boolean;
}

export interface GitHubView {
  installed: boolean;
  signedIn: boolean;
  account?: string;
  error?: string;
}

export interface LocalModelsView {
  ollama: boolean;
  lmstudio: boolean;
  models: { server: string; id: string; bytes?: number; fits: boolean; reason?: string }[];
}

export interface SetupItemView {
  name: string;
  ok: boolean;
  fix: string;
  install?: boolean;
  page?: string;
}

export interface State {
  connected: boolean;
  repo: string;
  origin?: string;
  projects: ProjectView[];
  project?: string;
  lead?: string;
  leads: Record<string, ConversationView>;
  threads: Record<string, ConversationView>;
  approvals: ApprovalCard[];
  selected?: string;
  factory?: FactoryView;
  metrics?: MetricsView;
  replay?: ReplayState;
  morning?: MorningView | null;
  triggers?: TriggersView;
  readiness?: ReadinessItemView[];
  context?: ContextView;
  readinessRunning?: boolean;
  error?: string;
  agents?: AgentStatusView[];
  models?: LocalModelsView;
  choices?: { models: Record<string, string>; keys: string[] };
  connectorKeys?: ConnectorKeys;
  connectorTest?: { connector: string; ok: boolean; text: string };
  signingIn?: string;
  github?: GitHubView;
  setup?: SetupItemView[];
  deliver?: DeliverState;
  log?: { mode: "off" | "local" | "research"; participant?: string };
  notes?: number;
  update?: UpdateView;
  background?: BackgroundView;
  install?: InstallView;
  stopped?: string;
  closing?: boolean;
}

export interface EnvironmentView {
  name: string;
  current?: string;
  previous?: string;
  at?: string;
  waiting?: string;
  auto: boolean;
}

export interface DeliverState {
  environments: EnvironmentView[];
  error?: string;
  running?: string;
  ask?: { env: string; question: string };
  result?: {
    env: string;
    sha?: string;
    ok: boolean;
    rolledBack?: boolean;
    reason?: string;
    steps: { name: string; command: string; ok: boolean; output: string }[];
  };
}

export interface TriggersView {
  triggers: {
    name: string;
    enabled: boolean;
    on: string;
    from: string;
    label: string;
    then: string;
    maxADay: number;
    stopAt: string;
    start?: string;
    end?: string;
    minutes?: number;
    tool?: string;
    last?: string;
    paused?: string;
    today: number;
  }[];
  stages: { zone: string; mode: string; stage: string }[];
  verified: string;
  activity: { at: string; type: string; text: string }[];
}

export interface MorningView {
  at: string;
  finished: boolean;
  skipped: { issue: number; reason: string }[];
  threads: {
    session: string;
    issue: number;
    state: string;
    checks?: { ok: boolean; commit: string };
    verdict?: string;
    tokens: number;
    minutes: number;
    parked: string[];
  }[];
}

export interface ReadinessItemView {
  name: string;
  level: "ok" | "warn" | "block";
  detail: string;
  fix?: string;
}

export interface MetricsView {
  threads: number;
  measures: { name: string; value: string; detail: string }[];
  zones: { zone: string; threads: number; tokens: number; minutes: number }[];
  advice?: { zone: string; mode: string; merged: number; reverted: number; approval: string; advice: string; reason: string }[];
  lessons?: { key: string; what: string; detail: string; threads: string[]; suggestion: string }[];
}

export interface ReplayState {
  runs: { at: string; agent: string; model?: string; solved: number; changes: { pr: number; solved: boolean; minutes: number }[] }[];
  running?: boolean;
  text?: string;
}

export interface UpdateView {
  current: string;
  allowed: boolean;
  why?: string;
  on: boolean;
  latest?: { version: string; url: string; notes: string[] };
  skipped?: string;
}

export interface InstallView {
  can: boolean;
  why?: string;
  phase: "idle" | "downloading" | "ready" | "error";
  version?: string;
  percent?: number;
  error?: string;
  busy?: boolean;
}

export interface BackgroundView {
  keep: boolean;
  login: boolean;
  loginAllowed: boolean;
  why?: string;
}

interface ProofView {
  commit: string;
  status: string;
  criteria: { id: string; text: string; status: string; evidence: { kind: string; ref: string; note: string }[] }[];
}
