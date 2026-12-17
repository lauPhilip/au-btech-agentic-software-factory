// Unit tests for short-lived credentials in src/credentials.ts: what a mint command may print, the one-hour limit, which secrets a process
// gets, and taking secrets out of the Wizard's own environment. Mint commands run through a fake runner, except one real shell command.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { longLived, MAX_MINUTES, mintSecret, parseMinted, resolveSecrets, takeSecrets } from "../src/credentials.ts";
import { deliver, type Exec } from "../src/delivery/run.ts";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const now = new Date("2030-01-01T12:00:00Z");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

test("a mint command prints JSON with a value and an expiry, or just the token", () => {
  assert.deepEqual(parseMinted(JSON.stringify({ value: "t1", expires_at: at(15) }), now), { value: "t1", expiresAt: new Date(at(15)) });
  assert.deepEqual(parseMinted("plain-token\n", now), { value: "plain-token", expiresAt: new Date(at(MAX_MINUTES)) });
  assert.throws(() => parseMinted(JSON.stringify({ value: "t", expires_at: at(24 * 60) }), now), /lives longer than 60 minutes/);
  assert.throws(() => parseMinted(JSON.stringify({ value: "t", expires_at: at(-1) }), now), /already expired/);
  assert.throws(() => parseMinted(JSON.stringify({ expires_at: at(5) }), now), /without a value/);
  assert.throws(() => parseMinted("  ", now), /printed nothing/);
  const rotated = JSON.stringify({ value: "t", expires_at: at(5), keys: { XERO_REFRESH_TOKEN: "r2", "bad name": "x", EMPTY: "" } });
  assert.deepEqual(parseMinted(rotated, now).keys, { XERO_REFRESH_TOKEN: "r2" }, "keys a mint hands back, with bad names and blanks dropped");
});

test("a failing mint command names the secret and the first line of its error", () => {
  const fail = () => {
    throw Object.assign(new Error("Command failed"), { stderr: "vault: permission denied\nmore" });
  };
  assert.throws(() => mintSecret("DEPLOY_TOKEN", "vault read", ".", fail, now), /could not mint DEPLOY_TOKEN: vault: permission denied$/);
  assert.equal(mintSecret("T", "node -e \"console.log('real')\"", tmpdir()).value, "real");
});

test("a process gets only the secrets it names: minted ones fresh, others from the vault, and the earliest expiry", () => {
  const runs: string[] = [];
  const run = (command: string) => (runs.push(command), JSON.stringify({ value: `v-${command}`, expires_at: command === "a" ? at(10) : at(30) }));
  const vault = { STATIC: "s", UNRELATED: "u" };
  const out = resolveSecrets(["A", "B", "STATIC", "MISSING"], { A: "a", B: "b" }, vault, ".", run, now);
  assert.deepEqual(out.env, { A: "v-a", B: "v-b", STATIC: "s" });
  assert.equal(out.expiresAt?.toISOString(), at(10));
  assert.deepEqual(runs, ["a", "b"]);
  const saved: object[] = [];
  const rotate = () => JSON.stringify({ value: "t", expires_at: at(5), keys: { R: "new" } });
  resolveSecrets(["A"], { A: "a" }, {}, ".", rotate, now, {}, (keys) => saved.push(keys));
  assert.deepEqual(saved, [{ R: "new" }], "keys a mint hands back go to the save callback");
  assert.deepEqual(longLived(["A", "STATIC"], { A: "a" }), ["STATIC"]);
});

test("takeSecrets moves named secrets out of an environment so child processes cannot inherit them", () => {
  const env: NodeJS.ProcessEnv = { PATH: "/bin", ECONOMIC_TOKEN: "x", DEPLOY_TOKEN: "y" };
  assert.deepEqual(takeSecrets(["ECONOMIC_TOKEN", "DEPLOY_TOKEN", "ABSENT", "DEPLOY_TOKEN"], env), { ECONOMIC_TOKEN: "x", DEPLOY_TOKEN: "y" });
  assert.deepEqual(env, { PATH: "/bin" });
});

test("each deploy step gets a freshly minted token, and a failed mint stops the deploy before it starts", async () => {
  const ROOT = resolve(import.meta.dirname, "..");
  const dir = mkdtempSync(join(tmpdir(), "factory-mint-"));
  for (const file of ["factory/autonomy.yaml", "factory/delivery.schema.json"]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(dir, file));
  }
  const yaml = readFileSync(join(ROOT, "factory/delivery.yaml"), "utf8").replace(
    "secrets: []",
    `secrets: [DEPLOY_TOKEN]\n    mint:\n      DEPLOY_TOKEN: node -e "console.log(Date.now())"`,
  );
  writeFileSync(join(dir, "factory/delivery.yaml"), yaml);
  writeFileSync(join(dir, ".gitignore"), ".factory/\n");
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=a@example.org", "commit", "-qm", "x", "--allow-empty"], { cwd: dir });
  const seen: (string | undefined)[] = [];
  const exec: Exec = async (_command, _cwd, _limit, env) => (seen.push(env?.DEPLOY_TOKEN), { ok: true, output: "" });
  const r = await deliver({ repo: dir, env: "staging", by: "Ada", exec, log: () => undefined, vault: { OTHER: "o" } });
  assert.equal(r.ok, true);
  assert.equal(seen.length, 3);
  assert.ok(seen.every((t) => /^\d+$/.test(t ?? "")));
  writeFileSync(join(dir, "factory/delivery.yaml"), yaml.replace('node -e "console.log(Date.now())"', "exit 4"));
  const failed = await deliver({ repo: dir, env: "staging", by: "Ada", exec, log: () => undefined });
  assert.equal(failed.ok, false);
  assert.match(failed.steps[0].output, /could not mint DEPLOY_TOKEN/);
  assert.equal(seen.length, 3);
});
