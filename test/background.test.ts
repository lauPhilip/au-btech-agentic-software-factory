// Tests for the Wizard's background mode: the saved keep-running and start-at-login switches and their defaults, when closing hides the
// window, the --background start, the Linux autostart file, where start at login is not offered, the hub messages the Settings page sends,
// the Settings page text, and which events give a notice while the window is closed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { initial, reduce } from "../wizard/ui/state.ts";
import { backgroundText } from "../wizard/ui/background.ts";
import {
  alreadyRunning,
  autostartText,
  Background,
  dataFolder,
  hideOnClose,
  loginItem,
  noticeFor,
  registerBackground,
  startHidden,
  type LoginSource,
} from "../wizard/server/background.ts";

const dir = () => mkdtempSync(join(tmpdir(), "background-"));
const source = (over: Partial<LoginSource> = {}): LoginSource & { calls: unknown[] } => {
  const calls: unknown[] = [];
  return {
    platform: "win32",
    packaged: true,
    store: false,
    exe: "C:/Apps/Factory Wizard.exe",
    home: dir(),
    setLoginItem: (s) => calls.push(s),
    calls,
    ...over,
  };
};

test("keep running is on and start at login off by default, and both switches are saved", () => {
  const file = join(dir(), "background.json");
  const login = source();
  const background = new Background(file, loginItem(login));
  assert.deepEqual(background.view(), { keep: true, login: false, loginAllowed: true });
  background.set({ keep: false, login: true });
  assert.deepEqual(new Background(file, loginItem(login)).view(), { keep: false, login: true, loginAllowed: true });
  assert.deepEqual(login.calls, [{ openAtLogin: true, args: ["--background"] }]);
});

test("closing hides the window only when keep running is on and something is set to run", () => {
  assert.equal(hideOnClose(true, [{ enabled: false }, { enabled: true }]), true);
  assert.equal(hideOnClose(true, [{ enabled: false }]), false);
  assert.equal(hideOnClose(true, []), false);
  assert.equal(hideOnClose(false, [{ enabled: true }]), false);
});

test("the first hide is told once, --background opens with no window, and each build has its own data folder", () => {
  const background = new Background(join(dir(), "background.json"), "no");
  assert.deepEqual([background.firstHide(), background.firstHide()], [true, false]);
  assert.equal(startHidden(["electron", "main.js", "--background"]), true);
  assert.equal(startHidden(["app.exe"], true), true);
  assert.equal(startHidden(["app.exe", "--repo", "x"]), false);
  assert.equal(dataFolder(undefined, true, "/appdata"), undefined);
  assert.equal(dataFolder(undefined, false, "/appdata"), join("/appdata", "Factory Wizard Dev"));
  assert.equal(dataFolder("/tmp/w", false, "/appdata"), resolve("/tmp/w"));
  assert.match(alreadyRunning("/appdata/Factory Wizard"), /already runs on \/appdata\/Factory Wizard\. Opened its window/);
});

test("on Linux start at login writes and removes an autostart file", () => {
  const login = source({ platform: "linux", exe: "/opt/Factory Wizard/factory-wizard" });
  const item = loginItem(login);
  assert.notEqual(typeof item, "string");
  const file = join(login.home, ".config/autostart/factory-wizard.desktop");
  new Background(join(dir(), "b.json"), item).set({ login: true });
  assert.equal(readFileSync(file, "utf8"), autostartText(login.exe));
  assert.match(readFileSync(file, "utf8"), /^Exec="\/opt\/Factory Wizard\/factory-wizard" --background$/m);
  new Background(join(dir(), "b.json"), item).set({ login: false });
  assert.equal(existsSync(file), false);
  assert.deepEqual(login.calls, []);
});

test("start at login is not offered from a checkout or in the Store build", () => {
  const checkout = new Background(join(dir(), "b.json"), loginItem(source({ packaged: false })));
  assert.deepEqual(checkout.set({ login: true }), { keep: true, login: false, loginAllowed: false, why: "Start at login works in the installed app." });
  assert.equal(loginItem(source({ store: true })), "The Store app can't start at login yet.");
});

test("the Settings page reads and changes the switches over the hub", () => {
  const hub = new Hub(() => ({ type: "hello" }));
  const seen: DeskEvent[] = [];
  const client = hub.attach((e) => seen.push(e));
  registerBackground(hub, new Background(join(dir(), "b.json"), loginItem(source())));
  client.receive({ type: "background.get" });
  client.receive({ type: "background.set", data: { keep: false, login: "yes" } });
  assert.deepEqual(
    seen.filter((e) => e.type === "background").map((e) => e.data),
    [
      { keep: true, login: false, loginAllowed: true },
      { keep: false, login: false, loginAllowed: true },
    ],
  );
});

test("the Settings page keeps the view and says what closing the window does", () => {
  const view = { keep: true, login: false, loginAllowed: false, why: "Start at login works in the installed app." };
  assert.deepEqual(reduce(initial, { type: "background", data: view }).background, view);
  assert.equal(backgroundText(undefined), "Checking...");
  assert.match(backgroundText(view), /keeps running in the tray .* Start at login works in the installed app\.$/);
  assert.equal(backgroundText({ ...view, keep: false, loginAllowed: true }), "Closing the window quits the Wizard, and jobs and triggers stop.");
});

test("a new thread to OK or a question gives a notice, other events do not", () => {
  assert.equal(noticeFor({ type: "thread.approval", data: { id: "1" } }), "A new thread waits for your OK.");
  assert.equal(noticeFor({ type: "thread.state", data: { state: "waiting" } }), "A thread asks you a question.");
  assert.equal(noticeFor({ type: "thread.state", data: { state: "working" } }), undefined);
  assert.equal(noticeFor({ type: "hello" }), undefined);
});
