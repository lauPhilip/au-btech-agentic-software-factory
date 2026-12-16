// Tests for `factory depends-on`: unit tests for reading Depends-On lines and judging each named pull request, and the command run through
// the CLI with a fake gh on PATH, both with a URL and from a GitHub Actions event. Split from cli.test.ts so they run at the same time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { checkDependsOn, dependsOnUrls, eventPullUrl, readDependsOn, type PullState } from "../src/checks/depends-on.ts";
import { CLI } from "./cli-repo.ts";

const A = "https://github.com/acme/db/pull/1";
const B = "https://github.com/acme/api/pull/2";
const C = "https://github.com/acme/web/pull/3";

test("Depends-On lines name pull requests; the check passes only when each is merged", () => {
  assert.deepEqual(dependsOnUrls(`Text.\n\nDepends-On: ${A}/\ndepends-on:  ${B}\nDepends-On: ${A}\nSee Depends-On: ${C} inline`), [A, B]);
  const pulls: Record<string, PullState> = {
    [A]: { merged: true, state: "closed" },
    [B]: { merged: false, state: "open" },
    [C]: { merged: false, state: "closed" },
  };
  const read = (url: string) => {
    if (!pulls[url]) throw new Error("HTTP 404: Not Found");
    return pulls[url];
  };
  assert.deepEqual(checkDependsOn(`Depends-On: ${A}`, read), []);
  assert.deepEqual(checkDependsOn("No lines.", read), []);
  const found = checkDependsOn(`Depends-On: ${B}\nDepends-On: ${C}\nDepends-On: https://github.com/acme/x/pull/9\nDepends-On: acme/db#1`, read);
  assert.deepEqual(
    found.map((v) => [v.sha, v.detail.split(";")[0]]),
    [
      [B, "is not merged yet"],
      [C, "was closed without merging"],
      ["https://github.com/acme/x/pull/9", "can't be read (HTTP 404: Not Found)"],
      ["acme/db#1", "is not a GitHub pull request URL, like https://github.com/owner/repo/pull/12"],
    ],
  );
  const dir = mkdtempSync(join(tmpdir(), "depends-on-"));
  writeFileSync(join(dir, "event.json"), JSON.stringify({ pull_request: { html_url: C } }));
  assert.equal(eventPullUrl(join(dir, "event.json")), C);
  assert.equal(eventPullUrl(""), undefined);
  assert.match(readDependsOn(undefined, read, "")[0]?.detail ?? "", /name a pull request URL/);
  assert.deepEqual(readDependsOn("https://github.com/acme/x/pull/9", read)[0].detail, "can't be read (HTTP 404: Not Found)");
  assert.deepEqual(
    readDependsOn(A, () => ({ merged: false, state: "open", body: `Depends-On: ${A.replace("1", "4")}` }))[0].detail,
    "is not merged yet; merge it first",
  );
});

test("factory depends-on reads the pull request with gh, by URL or from the Actions event", { skip: process.platform === "win32" }, () => {
  const bin = mkdtempSync(join(tmpdir(), "depends-on-gh-"));
  const pulls = {
    "repos/acme/web/pulls/3": { merged: false, state: "open", body: `Part.\n\nDepends-On: ${A}\nDepends-On: ${B}` },
    "repos/acme/db/pulls/1": { merged: true, state: "closed" },
    "repos/acme/api/pulls/2": { merged: false, state: "open" },
  };
  writeFileSync(join(bin, "pulls.json"), JSON.stringify(pulls));
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env node\nconst p = require(${JSON.stringify(join(bin, "pulls.json"))})[process.argv[3]];\nif (!p) { console.error("HTTP 404"); process.exit(1); }\nconsole.log(JSON.stringify(p));\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
  const run = (args: string[], extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, [CLI, "depends-on", ...args], { env: { ...env, ...extra }, encoding: "utf8" });
  const open = run([C]);
  assert.equal(open.status, 1);
  assert.match(open.stderr, /✗ depends-on: 1 violation\(s\)\n {2}https:\/\/github.com\/acme\/api\/pull\/2 \[depends-on\] is not merged yet/);
  pulls["repos/acme/api/pulls/2"].merged = true;
  writeFileSync(join(bin, "pulls.json"), JSON.stringify(pulls));
  writeFileSync(join(bin, "event.json"), JSON.stringify({ pull_request: { html_url: C } }));
  const merged = run([], { GITHUB_EVENT_PATH: join(bin, "event.json") });
  assert.equal(merged.status, 0, merged.stderr);
  assert.match(merged.stdout, /✓ depends-on: no violations/);
});
