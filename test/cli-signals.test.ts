// Tests for `factory signals pull`: the command lists firing alerts from a local Alertmanager through the signals connector, and unit tests
// for the signals logic behind it (allow-listed fields, issue text, one issue per fingerprint). Split from cli.test.ts so they run at the same time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { cpSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { alertsUrl, toSignals } from "../integrations/signals/src/server.mts";
import { issueFor, marker, pullSignals, type Issue, type Signal } from "../src/signals.ts";
import { CLI, MODULES, repo, ROOT } from "./cli-repo.ts";

test("factory signals pull lists firing alerts from a local Alertmanager through the signals connector", async () => {
  const { dir } = repo();
  cpSync(join(ROOT, "integrations"), join(dir, "integrations"), { recursive: true });
  symlinkSync(MODULES, join(dir, "node_modules"), "junction");
  const alerts = [{ fingerprint: "f1", startsAt: "2030-01-01T10:00:00Z", labels: { alertname: "Down", severity: "page", environment: "staging" }, status: { state: "active" } }];
  const server = createServer((req, res) => res.writeHead(req.url?.startsWith("/api/v2/alerts?active=true") ? 200 : 404).end(JSON.stringify(alerts)));
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as { port: number };
  const yaml = join(dir, "integrations/signals/connector.yaml");
  writeFileSync(yaml, readFileSync(yaml, "utf8").replace("https://alertmanager.example.com", `http://127.0.0.1:${port}`));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
  try {
    const verify = await run("integrations", "verify", "signals");
    assert.match(verify.stdout, /✓ contract signals: no violations/);
    const pull = await run("signals", "pull", "--dry-run");
    assert.match(pull.stdout, /• Signal: Down \(page\) \[f1\]\n✓ 1 firing alert\(s\); dry run, no issues opened/);
  } finally {
    server.close();
  }
});

const alert = (fingerprint: string, labels: Record<string, string>, state = "active") => ({
  fingerprint,
  startsAt: "2030-01-01T10:00:00Z",
  labels: { alertname: "HighErrorRate", severity: "critical", ...labels },
  annotations: { summary: "5xx above 5%", description: "customer 4711 Jane Doe failed checkout" },
  status: { state },
});

test("alerts become signals with only the allow-listed fields", () => {
  const [s, ...rest] = toSignals([alert("a1", { environment: "staging", customer: "4711", instance: "10.0.0.7" }), alert("a2", {}, "suppressed")]);
  assert.equal(rest.length, 0);
  assert.deepEqual(s, { fingerprint: "a1", name: "HighErrorRate", severity: "critical", summary: "5xx above 5%", startsAt: "2030-01-01T10:00:00Z", labels: { environment: "staging" } });
  assert.ok(!JSON.stringify(s).includes("Jane"));
  assert.equal(alertsUrl("https://am.example.com/").toString(), "https://am.example.com/api/v2/alerts?active=true&silenced=false&inhibited=false");
});

test("an issue names the alert, its labels and the last deploy to its environment", () => {
  const [s] = toSignals([alert("a1", { environment: "staging", service: "shop" })]) as Signal[];
  const issue = issueFor(s, { staging: { current: "0123456789abcdef", at: "2030-01-01T09:00:00Z" } });
  assert.equal(issue.title, "Signal: HighErrorRate (critical)");
  assert.deepEqual(issue.labels, ["signal"]);
  assert.match(issue.body, /Last deploy to staging:\*\* 0123456 at 2030-01-01T09:00:00Z/);
  assert.match(issue.body, /Labels:\*\* environment=staging, service=shop/);
  assert.ok(issue.body.endsWith(marker("a1")));
  assert.match(issueFor({ ...s, labels: { env: "prod" } }, {}).body, /Last deploy to prod:\*\* none recorded/);
});

test("pull opens one issue per new fingerprint and skips ones that already have an open issue", () => {
  const made: Issue[] = [];
  const gh = { openBodies: () => [`old\n${marker("a1")}`], create: (i: Issue) => (made.push(i), `https://github.com/o/r/issues/${made.length}`) };
  const signals = toSignals([alert("a1", {}), alert("a2", {}), alert("a2", {})]) as Signal[];
  assert.deepEqual(pullSignals(signals, {}, gh), { opened: ["https://github.com/o/r/issues/1"], skipped: ["a1", "a2"] });
  assert.equal(made.length, 1);
  assert.ok(made[0].body.includes(marker("a2")));
});
