// Tests for the Wizard update check: reading versions and release notes, which releases count, when checks may run, the saved switch and
// skipped version, the hub messages the UI sends, and when the Update button shows. Also auto-update (install.ts): where it may install, the
// download folder, the download and restart steps with a fake updater, plain error text, and the taskbar button text. Uses a fake fetch, so nothing reaches GitHub. A new file because test/wizard.test.ts
// and test/agents.test.ts are near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { canInstall, feedFor, Install, message, registerInstall, type InstallView, type Updater } from "../wizard/server/install.ts";
import { checkAllowed, latestRelease, newer, parseVersion, readNotes, registerUpdates, toRelease, Updates } from "../wizard/server/updates.ts";
import { initial, reduce } from "../wizard/ui/state.ts";
import { aboutText, buttonText, notice } from "../wizard/ui/update.ts";

const RELEASE = {
  tag_name: "v0.2.0",
  html_url: "https://github.com/o/r/releases/tag/v0.2.0",
  body: "Intro\n- Taskbar order is **saved**\n* Fixes from [#700](https://x)\n",
};
const fake =
  (body: unknown, ok = true) =>
  async () => ({ ok, json: async () => body });
const file = () => join(mkdtempSync(join(tmpdir(), "updates-")), "updates.json");

test("versions compare as x.y.z numbers, and other tags never count as newer", () => {
  assert.deepEqual(parseVersion("v1.10.2"), [1, 10, 2]);
  assert.equal(parseVersion("v1.0.0-beta.1"), undefined);
  assert.equal(newer("0.10.0", "0.9.9"), true);
  assert.equal(newer("v0.1.0", "0.1.0"), false);
  assert.equal(newer("0.0.9", "0.1.0"), false);
  assert.equal(newer("nightly", "0.1.0"), false);
});

test("release notes are the list lines in plain text, at most five", () => {
  assert.deepEqual(readNotes(RELEASE.body), ["Taskbar order is saved", "Fixes from #700"]);
  assert.equal(readNotes(Array.from({ length: 9 }, (_, i) => `- line ${i}`).join("\n")).length, 5);
});

test("drafts, pre-releases, odd tags and non-https links are not releases", () => {
  assert.deepEqual(toRelease(RELEASE), { version: "0.2.0", url: RELEASE.html_url, notes: ["Taskbar order is saved", "Fixes from #700"] });
  assert.equal(toRelease({ ...RELEASE, draft: true }), undefined);
  assert.equal(toRelease({ ...RELEASE, prerelease: true }), undefined);
  assert.equal(toRelease({ ...RELEASE, tag_name: "latest" }), undefined);
  assert.equal(toRelease({ ...RELEASE, html_url: "file:///c:/evil.exe" }), undefined);
  assert.equal(toRelease(undefined), undefined);
});

test("offline, refused or broken answers give no release", async () => {
  assert.equal(await latestRelease(fake(RELEASE, false), "u"), undefined);
  assert.equal(await latestRelease(async () => Promise.reject(new Error("offline")), "u"), undefined);
  assert.equal(await latestRelease(async () => ({ ok: true, json: async () => Promise.reject(new Error("bad json")) }), "u"), undefined);
});

test("checks run in the installed app or with a test URL, unless turned off for the computer or it is the Store build", () => {
  assert.deepEqual(checkAllowed({ packaged: true }), { allowed: true });
  assert.deepEqual(checkAllowed({ packaged: false, url: "http://127.0.0.1:1/latest" }), { allowed: true });
  assert.equal(checkAllowed({ packaged: false }).allowed, false);
  assert.equal(checkAllowed({ packaged: true, env: "off" }).allowed, false);
  assert.deepEqual(checkAllowed({ packaged: true, store: true, url: "http://127.0.0.1:1/latest" }), {
    allowed: false,
    why: "The Microsoft Store keeps this app up to date.",
  });
});

test("a newer release shows, the same one does not, and a failed check keeps the last answer", async () => {
  let answer: unknown = RELEASE;
  const updates = new Updates(file(), "0.1.0", { packaged: true }, async () => ({ ok: answer !== undefined, json: async () => answer }));
  assert.equal((await updates.check()).latest?.version, "0.2.0");
  answer = undefined;
  assert.equal((await updates.check()).latest?.version, "0.2.0");
  const same = new Updates(file(), "0.2.0", { packaged: true }, fake(RELEASE));
  assert.equal((await same.check()).latest, undefined);
});

test("the switch and a skipped version are saved, and an off switch stops asking", async () => {
  const path = file();
  let asked = 0;
  const get = async () => (asked++, { ok: true, json: async () => RELEASE });
  const updates = new Updates(path, "0.1.0", { packaged: true }, get);
  updates.skip("0.2.0");
  updates.setOn(false);
  const again = new Updates(path, "0.1.0", { packaged: true }, get);
  const view = await again.check();
  assert.deepEqual([view.on, view.skipped, view.latest, asked], [false, "0.2.0", undefined, 0]);
  const blocked = new Updates(file(), "0.1.0", { packaged: false }, get);
  assert.deepEqual([(await blocked.check()).on, asked], [false, 0]);
});

test("the hub answers update.get, saves update.set and update.skip, and tells every window", async () => {
  const hub = new Hub(() => ({ type: "hello" }));
  const seen: DeskEvent[] = [];
  const client = hub.attach((e) => seen.push(e));
  const stop = registerUpdates(hub, new Updates(file(), "0.1.0", { packaged: true }, fake(RELEASE)));
  const last = () => seen.filter((e) => e.type === "update").at(-1)?.data as { on: boolean; latest?: { version: string }; skipped?: string };
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(last().latest?.version, "0.2.0");
  client.receive({ type: "update.skip", data: { version: "0.2.0" } });
  assert.equal(last().skipped, "0.2.0");
  client.receive({ type: "update.set", data: { on: false } });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(last().on, false);
  client.receive({ type: "update.get" });
  assert.equal(last().on, false);
  stop();
});

test("the Update button shows for a newer version until it is skipped or put off, and About says where you stand", () => {
  const latest = { version: "0.2.0", url: "https://github.com/o/r/releases/tag/v0.2.0", notes: ["Fixes"] };
  const view = { current: "0.1.0", allowed: true, on: true, latest };
  const state = reduce(initial, { type: "update", data: view });
  assert.equal(notice(state.update)?.version, "0.2.0");
  assert.equal(notice(state.update, "0.2.0"), undefined);
  assert.equal(notice({ ...view, skipped: "0.2.0" }), undefined);
  assert.equal(notice({ ...view, on: false }), undefined);
  assert.equal(aboutText(view), "Version 0.2.0 is out.");
  assert.equal(aboutText({ ...view, latest: undefined }), "You have the latest version.");
  assert.equal(aboutText({ ...view, on: false }), "Update checks are off. Turn them on in Settings.");
  assert.equal(aboutText({ ...view, allowed: false, on: false, why: "Checks run in the installed app." }), "Checks run in the installed app.");
  assert.equal(aboutText(undefined), "");
  const install = { can: true, phase: "downloading" as const, version: "0.2.0", percent: 42 };
  assert.equal(buttonText("0.2.0", install), "Downloading 42%");
  assert.equal(buttonText("0.2.0", { ...install, phase: "ready" }), "Restart to update");
  assert.equal(buttonText("0.3.0", { ...install, phase: "ready" }), "Update 0.3.0");
  assert.equal(buttonText("0.2.0", { ...install, phase: "error" }), "Update 0.2.0");
});

class FakeUpdater implements Updater {
  autoDownload = true;
  autoInstallOnAppQuit = false;
  feed?: string;
  installed?: boolean[];
  fail?: Error;
  private readonly listeners = new Map<string, (arg: never) => void>();
  setFeedURL(options: { url: string }): void {
    this.feed = options.url;
  }
  async checkForUpdates(): Promise<unknown> {
    if (this.fail) throw this.fail;
    return {};
  }
  async downloadUpdate(): Promise<unknown> {
    this.emit("download-progress", { percent: 42.7 });
    this.emit("update-downloaded", {});
    return [];
  }
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    this.installed = [isSilent === true, isForceRunAfter === true];
  }
  on(event: string, listener: (arg: never) => void): unknown {
    this.listeners.set(event, listener);
    return this;
  }
  emit(event: string, arg: unknown): void {
    this.listeners.get(event)?.(arg as never);
  }
}

test("Windows, AppImage and .deb can install; Mac, the Store, other Linux and a checkout keep Download", () => {
  assert.deepEqual(canInstall({ platform: "win32", packaged: true }), { can: true });
  assert.equal(canInstall({ platform: "linux", packaged: true, appImage: "/home/a/Factory.AppImage" }).can, true);
  assert.equal(canInstall({ platform: "linux", packaged: true, packageType: "deb" }).can, true);
  assert.equal(canInstall({ platform: "linux", packaged: true, packageType: "rpm" }).can, false);
  assert.match(canInstall({ platform: "darwin", packaged: true }).why ?? "", /paid Apple signature/);
  assert.equal(canInstall({ platform: "win32", packaged: true, store: true }).why, "The Microsoft Store keeps this app up to date.");
  assert.equal(canInstall({ platform: "win32", packaged: false }).why, "From a checkout, update with git pull.");
  assert.equal(canInstall({ platform: "linux", packaged: false, testUrl: "http://127.0.0.1:1/latest" }).can, true);
});

test("the update files come from the release's download folder, or the test server", () => {
  assert.equal(feedFor("https://github.com/o/r/releases/tag/v0.2.0", "0.2.0"), "https://github.com/o/r/releases/download/v0.2.0");
  assert.equal(feedFor("https://x/releases/tag/v0.2.0", "0.2.0", "http://127.0.0.1:9/latest"), "http://127.0.0.1:9/download/v0.2.0");
  assert.match(message(new Error("getaddrinfo ENOTFOUND github.com")), /Could not reach/);
  assert.match(message(new Error("sha512 checksum mismatch")), /Nothing was installed/);
  assert.equal(message("odd\nsecond line"), "odd");
});

test("Update now downloads once with progress, and Restart asks first while agents work", async () => {
  const fake = new FakeUpdater();
  const seen: InstallView[] = [];
  let made = 0;
  const install = new Install(
    () => (made++, fake),
    { can: true },
    (v) => seen.push(v),
  );
  const done = await install.start("0.2.0", "https://x/download/v0.2.0");
  assert.deepEqual(
    [done.phase, done.version, fake.feed, fake.autoDownload, fake.autoInstallOnAppQuit],
    ["ready", "0.2.0", "https://x/download/v0.2.0", false, true],
  );
  assert.deepEqual(
    seen.map((v) => [v.phase, v.percent]),
    [
      ["downloading", 0],
      ["downloading", 42],
      ["ready", undefined],
    ],
  );
  await install.start("0.2.0", "https://x/download/v0.2.0");
  assert.equal(seen.length, 3);
  assert.equal(install.restart(false, true).busy, true);
  assert.equal(fake.installed, undefined);
  install.restart(true, true);
  assert.deepEqual(fake.installed, [true, true]);
  const blocked = new Install(() => (made++, fake), { can: false, why: "Mac" });
  assert.deepEqual(await blocked.start("0.2.0", "f"), { can: false, why: "Mac", phase: "idle" });
  assert.equal(made, 2);
});

test("a failed download says why in plain words and can be tried again", async () => {
  const fake = new FakeUpdater();
  fake.fail = new Error("connect ECONNREFUSED 127.0.0.1:1");
  const install = new Install(() => fake, { can: true });
  const failed = await install.start("0.2.0", "f");
  assert.deepEqual([failed.phase, failed.error], ["error", "Could not reach the download. Check your connection and try again."]);
  assert.equal(install.restart(true, false).phase, "error");
  fake.fail = undefined;
  assert.equal((await install.start("0.2.0", "f")).phase, "ready");
});

test("the hub starts the download for the version the check found, and answers install.get", async () => {
  const hub = new Hub(() => ({ type: "hello" }));
  const seen: DeskEvent[] = [];
  const client = hub.attach((e) => seen.push(e));
  const updates = new Updates(file(), "0.1.0", { packaged: true }, fake(RELEASE));
  await updates.check();
  const fakeUpdater = new FakeUpdater();
  const install = new Install(
    () => fakeUpdater,
    { can: true },
    (data) => hub.broadcast({ type: "install", data }),
  );
  registerInstall(hub, install, updates, () => true);
  client.receive({ type: "install.start" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fakeUpdater.feed, "https://github.com/o/r/releases/download/v0.2.0");
  client.receive({ type: "install.restart" });
  const last = () => seen.filter((e) => e.type === "install").at(-1)?.data as InstallView;
  assert.deepEqual([last().phase, last().busy], ["ready", true]);
  client.receive({ type: "install.get" });
  assert.equal(last().busy, undefined);
});
