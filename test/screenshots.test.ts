// Unit tests for Verify screenshots (wizard/server/screenshots.ts): the config and its defaults, which changes count as UI, and a full run
// that starts a tiny app at the base commit and at the thread's commit with a fake capture. A new file because test/verify.test.ts is near
// the 300-line limit. Also the data URLs the UI gets, and the thread state that keeps them.
// The test app keeps its page in memory and is slow to stop, like a real dev server, so the after side must wait for the port to be free.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readShots, touchesUi, verifyShots, withImages, type Capture } from "../wizard/server/screenshots.ts";
import { initial, reduce } from "../wizard/ui/state.ts";

const SERVE = `import { createServer } from "node:http"; import { readFileSync } from "node:fs";
const page = readFileSync("web/index.html");
createServer((_q, s) => s.end(page)).listen(Number(process.argv[2]));
process.on("SIGTERM", () => setTimeout(() => process.exit(), 1500));\n`;

function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
}

test("screenshots config needs start and url, and fills in pages, widths and UI files", () => {
  assert.equal(readShots(undefined), undefined);
  assert.throws(() => readShots({ start: "npm run dev" }), /needs start and url/);
  const c = readShots({ start: "npm run dev", url: "http://localhost:5173/" })!;
  assert.deepEqual([c.url, c.pages, c.widths, c.waitSeconds], ["http://localhost:5173", ["/"], [1280, 375], 60]);
  assert.ok(touchesUi(["src/App.tsx"], c.ui));
  assert.ok(touchesUi(["Views/Home/Index.cshtml"], c.ui));
  assert.ok(!touchesUi(["src/api.ts", "README.md"], c.ui));
  assert.deepEqual(readShots({ start: "x", url: "http://h", pages: ["/a"], widths: [800], ui: ["web/**"] })!.widths, [800]);
});

test("a UI change gets before and after shots at each width with console lines; other changes get none", async () => {
  const repo = mkdtempSync(join(tmpdir(), "shots-"));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
  mkdirSync(join(repo, "web"));
  writeFileSync(join(repo, "serve.mjs"), SERVE);
  writeFileSync(join(repo, "web/index.html"), "<p>Before</p>");
  writeFileSync(join(repo, ".gitignore"), ".factory/\n");
  git(repo, "init", "-q");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  const base = git(repo, "rev-parse", "HEAD");
  const worktree = join(repo, ".factory/worktrees/thread");
  git(repo, "worktree", "add", "-q", "-b", "t", worktree);
  const port = await freePort();
  const config = readShots({
    start: `"${process.execPath}" serve.mjs ${port}`,
    url: `http://127.0.0.1:${port}`,
    pages: ["/", "/orders"],
    widths: [1280, 375],
  })!;
  const seen: string[] = [];
  const capture: Capture = async (url, width) => {
    const body = await (await fetch(url)).text();
    seen.push(`${body} ${url.replace(/^http:\/\/[^/]+/, "")} ${width}`);
    return { png: Buffer.from(body), console: body.includes("After") ? ["error: boom"] : [] };
  };
  const job = { repo, worktrees: ".factory/worktrees", config, base, commit: base, worktree, thread: "thread-1", capture };
  assert.equal(await verifyShots(job), undefined);

  writeFileSync(join(worktree, "web/index.html"), "<p>After</p>");
  git(worktree, "commit", "-qam", "change");
  const record = (await verifyShots({ ...job, commit: git(worktree, "rev-parse", "HEAD") }))!;
  assert.deepEqual(record.errors, []);
  assert.deepEqual(
    record.shots.map((s) => `${s.side} ${s.page} ${s.width}`),
    ["before / 1280", "before / 375", "before /orders 1280", "before /orders 375", "after / 1280", "after / 375", "after /orders 1280", "after /orders 375"],
  );
  assert.ok(seen.slice(0, 4).every((s) => s.startsWith("<p>Before</p>")) && seen.slice(4).every((s) => s.startsWith("<p>After</p>")));
  assert.equal(readFileSync(join(record.folder, "after-orders-375.png"), "utf8"), "<p>After</p>");
  assert.deepEqual(record.shots.at(-1)!.console, ["error: boom"]);
  assert.ok(!existsSync(join(repo, ".factory/worktrees", `shots-${base.slice(0, 7)}-thread`)));
  const ui = withImages(record);
  assert.equal(ui.shots[0].src, `data:image/png;base64,${Buffer.from("<p>Before</p>").toString("base64")}`);
  const state = reduce(
    { ...initial, threads: { "thread-1": { id: "thread-1", items: [] } as never } },
    { type: "verify.screenshots", session: "thread-1", data: ui },
  );
  assert.equal(state.threads["thread-1"].shots?.shots.length, 8);
});

test("an app that never answers, or a capture that never ends, is reported as an error, not a hang", async () => {
  const repo = mkdtempSync(join(tmpdir(), "shots-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
  writeFileSync(join(repo, "index.html"), "<p>x</p>");
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "init");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "index.html"), "<p>y</p>");
  const port = await freePort();
  const config = readShots({ start: `"${process.execPath}" -e ""`, url: `http://127.0.0.1:${port}`, wait_seconds: 1 })!;
  const record = (await verifyShots({
    repo,
    worktrees: ".factory/worktrees",
    config,
    base,
    commit: base,
    worktree: repo,
    thread: "t2",
    capture: async () => ({ png: Buffer.from(""), console: [] }),
  }))!;
  assert.deepEqual(record.shots, []);
  assert.equal(record.errors.length, 2);
  assert.match(record.errors[1], /^after: the app did not answer at .+ within 1s$/);

  const up = `"${process.execPath}" -e "require('http').createServer((q, s) => s.end('x')).listen(${port})"`;
  const stuck = { ...config, start: up, wait_seconds: 1, waitSeconds: 1 };
  const hung = (await verifyShots({
    repo,
    worktrees: ".factory/worktrees",
    config: stuck,
    base,
    commit: base,
    worktree: repo,
    thread: "t3",
    capture: () => new Promise(() => {}),
  }))!;
  assert.deepEqual(hung.shots, []);
  assert.match(hung.errors.join("\n"), /after: the capture of \/ at 1280px did not finish within 1s/);
});
