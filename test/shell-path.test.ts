// Tests for wizard/server/shell-path.ts: the installed Wizard on Mac and Linux reads PATH from the login shell, puts it first without repeats,
// falls back to the Homebrew and /usr/local folders when the shell fails, ignores shell banners, and leaves Windows and checkouts alone.
// The last test runs a real bash login shell with its own HOME. A new file because test/agents.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixPath, mergePath, readShellPath, type Run } from "../wizard/server/shell-path.ts";

const MARK = "__FACTORY_WIZARD_ENV__";
const answer =
  (path: string): Run =>
  () =>
    `Welcome back!\nPATH=/banner/bin\n${MARK}\nHOME=/x\nPATH=${path}\n${MARK}\n`;
const fails: Run = () => {
  throw new Error("timed out");
};

test("reads PATH from between the markers, not from a banner", () => {
  assert.equal(readShellPath("/bin/zsh", {}, answer("/opt/homebrew/bin:/usr/bin")), "/opt/homebrew/bin:/usr/bin");
  assert.equal(readShellPath("/bin/zsh", {}, fails), undefined);
  assert.equal(
    readShellPath("/bin/zsh", {}, () => "no markers"),
    undefined,
  );
});

test("merges folders in order without repeats or empty parts", () => {
  assert.equal(mergePath("/a:/b", "/b:/c::", undefined), "/a:/b:/c");
});

test("the installed app on a Mac puts the shell's PATH first, and asks the user's own shell", () => {
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", SHELL: "/usr/local/bin/fish" };
  let asked = "";
  const exec: Run = (shell, args, e) => ((asked = shell), answer("/Users/me/.nvm/bin:/usr/bin")(shell, args, e));
  assert.equal(fixPath(true, env, "darwin", exec), true);
  assert.equal(env.PATH, "/Users/me/.nvm/bin:/usr/bin:/bin");
  assert.equal(asked, "/usr/local/bin/fish");
});

test("when the shell fails, Homebrew and /usr/local go first", () => {
  const mac: NodeJS.ProcessEnv = { PATH: "/usr/bin" };
  fixPath(true, mac, "darwin", fails);
  assert.equal(mac.PATH, "/opt/homebrew/bin:/usr/local/bin:/usr/bin");
  const linux: NodeJS.ProcessEnv = { PATH: "/usr/bin" };
  fixPath(true, linux, "linux", fails);
  assert.equal(linux.PATH, "/usr/local/bin:/usr/bin");
});

test("Windows and runs from a checkout keep their PATH", () => {
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin" };
  assert.equal(fixPath(false, env, "darwin", answer("/x")), false);
  assert.equal(fixPath(true, env, "win32", answer("/x")), false);
  assert.equal(env.PATH, "/usr/bin");
});

test("a real bash login shell adds the folder its profile puts on PATH", { skip: process.platform === "win32" }, () => {
  const home = mkdtempSync(join(tmpdir(), "shell-home-"));
  writeFileSync(join(home, ".bash_profile"), `echo "hello from the profile"\nexport PATH="${home}/tools:$PATH"\n`);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, SHELL: "/bin/bash", PATH: "/usr/bin:/bin" };
  fixPath(true, env, "linux");
  assert.equal(env.PATH?.split(":")[0], join(home, "tools"));
  assert.ok(env.PATH?.split(":").includes("/bin"));
});
