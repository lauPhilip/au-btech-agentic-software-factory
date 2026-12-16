// Tests for the new-package check in src/security/lockfile.ts and packages.ts: which name@version a lockfile change adds and which are new
// direct dependencies, the licence and allow-entry rules, each rule against a fake lookup, and `factory packages` end to end in a temp repo
// against a local fake of the OSV API, the npm registry and the downloads API. No real network is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { diffPackages, lockPackages } from "../src/security/lockfile.ts";
import { checkAllow, checkPackages, licenceOk, type Lookup } from "../src/security/packages.ts";
import { DEFAULTS } from "../src/security/config.ts";
import { CLI, repo, TRAILER } from "./cli-repo.ts";

const lock = (packages: Record<string, object>) => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, ...packages } });
const reg = (name: string, version: string) => `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`;
const entry = (name: string, version: string, license = "MIT") => ({ version, resolved: reg(name, version), license });
const NOW = new Date("2026-12-15T12:00:00Z");
const pkg = (name: string, extra: object = {}) => ({
  name,
  version: "1.0.0",
  lockfile: "package-lock.json",
  resolved: reg(name, "1.0.0"),
  license: "MIT",
  direct: false,
  ...extra,
});

test("lockfiles v1 and v3 give each package once, without links and bundled ones", () => {
  const v3 = lock({
    "node_modules/a": entry("a", "1.0.0"),
    "node_modules/a/node_modules/b": entry("b", "2.0.0"),
    "node_modules/w": { link: true },
    "packages/w": { version: "0.1.0" },
  });
  assert.deepEqual([...lockPackages(v3).keys()], ["a@1.0.0", "b@2.0.0"]);
  const v1 = JSON.stringify({
    lockfileVersion: 1,
    dependencies: { a: { version: "1.0.0", dependencies: { b: { version: "2.0.0" } } }, c: { version: "1.0.0", inBundle: true } },
  });
  assert.deepEqual([...lockPackages(v1).keys()], ["a@1.0.0", "b@2.0.0"]);
  assert.equal(lockPackages("").size, 0);
});

test("a change adds only name@versions that were not there before, and marks new direct dependencies", () => {
  const before = { lock: lock({ "node_modules/a": entry("a", "1.0.0") }), pkg: '{"dependencies":{"a":"^1.0.0"}}' };
  const after = {
    lock: lock({ "node_modules/a": entry("a", "1.1.0"), "node_modules/b": entry("b", "2.0.0"), "node_modules/c": entry("c", "1.0.0") }),
    pkg: '{"dependencies":{"a":"^1.1.0","b":"^2.0.0"}}',
  };
  const found = diffPackages("package-lock.json", before, after).map((p) => `${p.name}@${p.version}:${p.direct}`);
  assert.deepEqual(found, ["a@1.1.0:false", "b@2.0.0:true", "c@1.0.0:false"]);
});

test("licences pass if one of OR or all of AND are on the list", () => {
  const ok = ["MIT", "ISC"];
  assert.ok(licenceOk("MIT", ok));
  assert.ok(licenceOk("(WTFPL OR MIT)", ok));
  assert.ok(licenceOk("MIT AND ISC", ok));
  assert.ok(!licenceOk("MIT AND GPL-3.0", ok));
  assert.ok(!licenceOk("GPL-3.0", ok));
  assert.ok(!licenceOk(undefined, ok));
});

test("an allow entry names one package with a reason, an owner and a review date", () => {
  const good = { package: "left-pad@1.3.0", reason: "Needed by the old billing code", owner: "@a", review_by: "2027-06-15" };
  assert.deepEqual(checkAllow([good], "2026-12-15"), []);
  const rules = checkAllow([{ package: "left-*", reason: "ok", owner: "", review_by: "2026-01-01" }], "2026-12-15").map((v) => v.detail);
  assert.deepEqual(rules, [
    "name one package, like left-pad or left-pad@1.3.0",
    "give a reason of at least 4 words",
    "add an owner",
    "review_by 2026-01-01 has passed; look at it again",
  ]);
});

test("each rule fails a new package with a plain message, and an allow entry skips one", async () => {
  const lookup: Lookup = {
    holes: async (pkgs) => pkgs.map((p) => (p.name === "holey" ? ["GHSA-xxxx-yyyy-zzzz"] : [])),
    published: async (name) => (name === "made_up" ? undefined : name === "fresh" ? "2026-12-14T00:00:00Z" : "2025-01-01T00:00:00Z"),
    downloads: async (name) => (name === "rare" ? 12 : 50_000),
  };
  const found = [
    pkg("ok", { direct: true }),
    pkg("holey"),
    pkg("fresh"),
    pkg("made_up"),
    pkg("gpl", { license: "GPL-3.0" }),
    pkg("gitdep", { resolved: "git+ssh://git@github.com/x/gitdep.git#abc" }),
    pkg("rare", { direct: true }),
    pkg("allowed", { license: "GPL-3.0" }),
  ];
  const allow = [{ package: "allowed", reason: "Reviewed by legal in December", owner: "@a", review_by: "2027-06-15" }];
  const out = await checkPackages(found, { ...DEFAULTS.packages, allow }, lookup, NOW);
  assert.deepEqual(
    out.map((v) => `${v.rule} ${v.detail.split(" ").slice(0, 2).join(" ")}`),
    [
      "package-source gitdep@1.0.0 comes",
      "package-licence gpl@1.0.0 has",
      "package-hole holey@1.0.0 has",
      "package-age fresh@1.0.0 was",
      "package-missing made_up@1.0.0 is",
      "package-downloads rare@1.0.0 had",
    ],
  );
  assert.match(out[2].detail, /https:\/\/osv\.dev\/vulnerability\/GHSA-xxxx-yyyy-zzzz/);
  assert.match(out[3].detail, /published 1 day\(s\) ago; wait 7 days/);
  assert.deepEqual(await checkPackages([], DEFAULTS.packages, lookup, NOW), []);
});

function fake(): Promise<{ url: string; close: () => void; hits: string[] }> {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const send = (status: number, body: object) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/v1/querybatch") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { queries } = JSON.parse(body) as { queries: { package: { name: string } }[] };
        send(200, { results: queries.map((q) => (q.package.name === "@evil/pkg" ? { vulns: [{ id: "MAL-2026-1" }] } : {})) });
      });
    } else if (req.url?.startsWith("/downloads/")) send(200, { downloads: 5 });
    else if (req.url === "/@evil%2Fpkg") send(200, { time: { "1.0.0": new Date(Date.now() - 2.5 * 86_400_000).toISOString() } });
    else send(404, {});
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close(), hits })),
  );
}

function run(dir: string, env: NodeJS.ProcessEnv, ...args: string[]): Promise<{ code: number | null; err: string }> {
  return new Promise((done) => {
    let err = "";
    const child = spawn(process.execPath, [CLI, ...args], { cwd: dir, env: { ...process.env, ...env } });
    child.stderr.on("data", (c) => (err += c));
    child.on("close", (code) => done({ code, err }));
  });
}

test("factory packages checks the packages a range adds, and makes no call when there are none", { timeout: 60_000 }, async () => {
  const server = await fake();
  try {
    const env = { FACTORY_OSV_URL: server.url, FACTORY_NPM_URL: server.url, FACTORY_DOWNLOADS_URL: server.url };
    const { dir, commit } = repo();
    commit(`(add): app${TRAILER}`, { "package.json": "{}", "package-lock.json": lock({}) });
    assert.doesNotMatch((await run(dir, env, "packages", "HEAD~1..HEAD")).err, /fatal/, "a new lockfile prints no git error");
    commit(`(add): readme${TRAILER}`, { "README.md": "hi\n" });
    assert.equal((await run(dir, env, "packages", "HEAD~1..HEAD")).code, 0);
    assert.deepEqual(server.hits, []);
    commit(`(add): evil${TRAILER}`, {
      "package.json": '{"dependencies":{"@evil/pkg":"1.0.0"}}',
      "package-lock.json": lock({ "node_modules/@evil/pkg": entry("@evil/pkg", "1.0.0") }),
    });
    const out = await run(dir, env, "packages", "HEAD~1..HEAD");
    assert.equal(out.code, 1, out.err);
    assert.match(out.err, /✗ packages: 3 violation\(s\)/);
    assert.match(out.err, /package-lock\.json \[package-hole\] @evil\/pkg@1\.0\.0 has known holes: https:\/\/osv\.dev\/vulnerability\/MAL-2026-1/);
    assert.match(out.err, /\[package-age\] @evil\/pkg@1\.0\.0 was published 2 day\(s\) ago/);
    assert.match(out.err, /\[package-downloads\] @evil\/pkg@1\.0\.0 had 5 downloads last week/);
    assert.match(out.err, /add a reviewed allow entry in factory\/security\.yaml/);
    const down = await run(dir, { ...env, FACTORY_OSV_URL: "http://127.0.0.1:9" }, "packages", "HEAD~1..HEAD");
    assert.equal(down.code, 2);
    assert.match(down.err, /✗ packages: could not run\. could not reach 127\.0\.0\.1:9/);
  } finally {
    server.close();
  }
});
