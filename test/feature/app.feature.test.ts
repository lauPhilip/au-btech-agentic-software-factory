// Feature tests for opening Factory Wizard: the header lists the repo's projects, the Project page shows the picked one's settings, and the lead
// starts on the project's agent and answers in the chat, with the agent icon on its replies and a person icon on yours. Runs the real app with the fake agent; see test/feature/wizard.ts. The About window opens from the header and says whether update checks run. Without --repo it opens the last repo used, and with no repo at all a Welcome window says what to do; its Set up a new factory opens the setup window.
// With FACTORY_WIZARD_UPDATE_URL on a fake release server, a newer version shows an Update button on the taskbar; its window lists what changed, and Skip
// this version hides it, also after a reload. About still says it is out, and the Settings switch turns checks off. The Store build (FACTORY_WIZARD_STORE=1)
// shows no Update button, even with a newer release, and About says the Store keeps it up to date. Update now downloads the new version from the
// fake server's latest.yml, checks its sha512, and the window and taskbar then say Restart to update (not on a Mac, which keeps Download). The other tests turn update checks off, so the installed app never asks GitHub in CI.
// The installed app on Mac and Linux, started with a short PATH, finds node, npx and git through the login shell (SHELL), as from the Dock or a menu.
// The page is safe: it loads from wizard://, has no Node, sees only send and onEvent from the preload, and its CSP blocks inline scripts and outside fetches.
import { after, before, test } from "node:test";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import assert from "node:assert/strict";
import { openPage, openWizard, pickProject, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  process.env.FACTORY_WIZARD_UPDATES = "off";
  wizard = await openWizard();
});

after(async () => {
  await wizard?.close();
});

test("the window opens on the repo and lists its projects in the header", async () => {
  const { page, repo } = wizard;
  assert.equal(await page.title(), "Factory Wizard");
  await page.locator(".appbar").getByRole("option", { name: "demo" }).waitFor({ state: "attached" });
  assert.equal(await page.locator(".appbar").getByText(repo).count(), 0);
  assert.equal(await page.locator(".taskbar__item--update").count(), 0);
});

test("the page runs on wizard:// with no Node, only the preload bridge, and a strict CSP", async () => {
  const { page } = wizard;
  assert.match(page.url(), /^wizard:\/\//);
  const seen = await page.evaluate(async () => {
    const w = window as unknown as Record<string, unknown>;
    const violated: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => violated.push(e.effectiveDirective));
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.body.append(script);
    await fetch("https://example.com/").catch(() => undefined);
    await new Promise((r) => setTimeout(r, 200));
    return {
      require: typeof w.require,
      process: typeof w.process,
      bridge: Object.keys(w.wizard as object).sort(),
      injected: w.injected ?? false,
      violated: violated.sort(),
    };
  });
  assert.deepEqual(seen, {
    require: "undefined",
    process: "undefined",
    bridge: ["onEvent", "send"],
    injected: false,
    violated: ["connect-src", "script-src-elem"],
  });
});

test("picking a project shows its description, repos and thread settings on the Project page", async () => {
  const { page } = wizard;
  await pickProject(page);
  await openPage(page, "Project");
  await page.getByText("A demo project for feature tests.").waitFor();
  await page.getByText("example/demo (main)").waitFor();
  await page.getByText("New threads: ask me first.", { exact: false }).waitFor();
  await openPage(page, "Workbench");
});

test("the lead starts on the fake agent, offers starter tasks and a hint, and answers a message", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  const box = page.getByRole("textbox", { name: "Message the lead" });
  const starter = page.getByRole("button", { name: "Explain this repo to me in plain words" });
  await starter.waitFor();
  assert.match((await box.getAttribute("placeholder")) ?? "", /^Tell the lead what you want/);
  await box.fill("hello there");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Done: hello there").waitFor();
  assert.equal(await starter.count(), 0);
  await page.getByText(/Lead · .*claude/).waitFor();
  const chat = page.locator("wizard-lead");
  const reply = chat.locator(".entry--agent", { hasText: "Done: hello there" });
  const mine = chat.locator(".entry--user", { hasText: "hello there" });
  await reply.getByRole("img", { name: "Lead" }).waitFor();
  await mine.getByRole("img", { name: "You" }).waitFor();
  const icon = (await reply.getByRole("img", { name: "Lead" }).boundingBox())!;
  assert.deepEqual([icon.width, icon.height], [20, 20]);
  assert.ok((await mine.getByRole("img", { name: "You" }).boundingBox())!.x > (await mine.locator(".entry__said").boundingBox())!.x);
  assert.equal(await page.locator("wizard-threads .avatar").count(), 0);
});

test("About shows the version and links, and Escape closes it", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "About", exact: true }).click();
  const box = page.getByRole("dialog", { name: "About Factory Wizard" });
  await box.getByText(/Factory Wizard \d+\.\d+\.\d+/).waitFor();
  await box.getByRole("link", { name: "Report a bug" }).waitFor();
  await box.getByText("Turned off on this computer (FACTORY_WIZARD_UPDATES=off).").waitFor();
  await page.keyboard.press("Escape");
  await box.waitFor({ state: "detached" });
});

test("without --repo, from a folder that is not a factory repo, the window opens the last repo used", async () => {
  const last = await openWizard({ start: "recent" });
  try {
    await last.page.locator(".appbar").getByRole("option", { name: "demo" }).waitFor({ state: "attached" });
  } finally {
    await last.close();
  }
});

test("with no repo yet, a Welcome window explains it, says when a folder is not a factory repo, and then opens the picked repo", async () => {
  const fresh = await openWizard({ start: "welcome" });
  try {
    const { page, app } = fresh;
    await page.getByRole("heading", { name: "Welcome to Factory Wizard" }).waitFor();
    await page.getByRole("link", { name: "Set up in a terminal" }).waitFor();
    await page.getByRole("link", { name: "Set up a new factory" }).waitFor();
    await page.getByRole("link", { name: "Open a factory repo" }).click();
    await page
      .getByRole("alert")
      .getByText(/not a factory repo/)
      .waitFor();
    const main = app.waitForEvent("window");
    await page.getByRole("link", { name: "Open a factory repo" }).click();
    const next = await main;
    await next.waitForSelector("wizard-app");
    await next.locator(".appbar").getByRole("option", { name: "demo" }).waitFor({ state: "attached" });
  } finally {
    await fresh.close();
  }
});

test("with no repo yet, Set up a new factory in the Welcome window opens the setup window at step 1", async () => {
  const fresh = await openWizard({ start: "welcome" });
  try {
    const opened = fresh.app.waitForEvent("window");
    await fresh.page.getByRole("link", { name: "Set up a new factory" }).click();
    const setup = await opened;
    await setup.getByRole("heading", { name: "1 Your code" }).waitFor();
    await setup.getByRole("button", { name: "Pick a folder" }).waitFor();
  } finally {
    await fresh.close();
  }
});

test("a newer release shows an Update button with what changed, and Skip this version hides it for good", async () => {
  const release = {
    tag_name: "v9.9.9",
    html_url: "https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/tag/v9.9.9",
    body: "- Faster start\n- Fewer clicks",
  };
  const server = createServer((_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(release)));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.FACTORY_WIZARD_UPDATES = "";
  process.env.FACTORY_WIZARD_UPDATE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest`;
  const updated = await openWizard();
  try {
    const { page } = updated;
    const taskbar = page.getByRole("navigation", { name: "Taskbar" });
    await taskbar.getByRole("button", { name: "Update 9.9.9" }).click();
    const box = page.getByRole("dialog", { name: "Factory Wizard 9.9.9 is out" });
    await box.getByText("Fewer clicks").waitFor();
    if (process.platform === "darwin") assert.equal(await box.getByRole("link", { name: "Download" }).getAttribute("href"), release.html_url);
    else await box.getByRole("button", { name: "Update now" }).waitFor();
    await box.getByRole("button", { name: "Skip this version" }).click();
    await box.waitFor({ state: "detached" });
    await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Reload" }).click();
    await taskbar.getByRole("button", { name: "Desktop" }).waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await taskbar.getByRole("button", { name: "Update 9.9.9" }).count(), 0);
    await page.getByRole("button", { name: "About", exact: true }).click();
    const about = page.getByRole("dialog", { name: "About Factory Wizard" });
    await about.getByText("Version 9.9.9 is out.").waitFor();
    await page.keyboard.press("Escape");
    await openPage(page, "Settings");
    const switcher = page.getByRole("checkbox", { name: "Tell me when a new version is out" });
    assert.equal(await switcher.isChecked(), true);
    await switcher.uncheck();
    await page.locator("main.page").getByText("Update checks are off.", { exact: false }).waitFor();
  } finally {
    delete process.env.FACTORY_WIZARD_UPDATE_URL;
    process.env.FACTORY_WIZARD_UPDATES = "off";
    await updated.close();
    server.close();
  }
});

test("Update now downloads and checks the new version, then offers Restart to update", { skip: process.platform === "darwin" }, async () => {
  const release = {
    tag_name: "v9.9.9",
    html_url: "https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/tag/v9.9.9",
    body: "- Faster start",
  };
  const bytes = Buffer.from("not a real installer, only bytes to download and check");
  const sha512 = createHash("sha512").update(bytes).digest("base64");
  const names =
    process.platform === "win32" ? ["Factory-Wizard-Setup-9.9.9.exe"] : ["Factory-Wizard-9.9.9-linux-x86_64.AppImage", "Factory-Wizard-9.9.9-linux-amd64.deb"];
  const files = names.map((url) => `  - url: ${url}\n    sha512: ${sha512}\n    size: ${bytes.length}\n`).join("");
  const yml = `version: 9.9.9\nfiles:\n${files}path: ${names[0]}\nsha512: ${sha512}\nreleaseDate: '2026-12-16T00:00:00.000Z'\n`;
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    if (req.url === "/latest") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(release));
    if (/^\/download\/v9\.9\.9\/latest(-linux)?\.yml/.test(req.url ?? "")) return res.writeHead(200, { "content-type": "text/yaml" }).end(yml);
    if (names.some((name) => req.url === `/download/v9.9.9/${name}`)) return res.writeHead(200, { "content-length": bytes.length }).end(bytes);
    res.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.FACTORY_WIZARD_UPDATES = "";
  process.env.FACTORY_WIZARD_UPDATE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest`;
  const updated = await openWizard();
  try {
    const { page } = updated;
    const taskbar = page.getByRole("navigation", { name: "Taskbar" });
    await taskbar.getByRole("button", { name: "Update 9.9.9" }).click();
    const box = page.getByRole("dialog", { name: "Factory Wizard 9.9.9 is out" });
    await box.getByRole("button", { name: "Update now" }).click();
    await box.getByRole("button", { name: "Restart to update" }).waitFor({ timeout: 60_000 });
    await box.getByText("Ready. The Wizard restarts with the new version", { exact: false }).waitFor();
    assert.ok(
      names.some((name) => asked.includes(`/download/v9.9.9/${name}`)),
      asked.join(", "),
    );
    await page.keyboard.press("Escape");
    await taskbar.getByRole("button", { name: "Restart to update" }).waitFor();
  } finally {
    delete process.env.FACTORY_WIZARD_UPDATE_URL;
    process.env.FACTORY_WIZARD_UPDATES = "off";
    await updated.close();
    server.close();
  }
});

test("the Store build never shows the Update button, and About says the Store updates it", async () => {
  const release = {
    tag_name: "v9.9.9",
    html_url: "https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/tag/v9.9.9",
    body: "- Faster start",
  };
  const server = createServer((_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(release)));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.FACTORY_WIZARD_UPDATES = "";
  process.env.FACTORY_WIZARD_STORE = "1";
  process.env.FACTORY_WIZARD_UPDATE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest`;
  const store = await openWizard();
  try {
    const { page } = store;
    const taskbar = page.getByRole("navigation", { name: "Taskbar" });
    await taskbar.getByRole("button", { name: "Desktop" }).waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await taskbar.getByRole("button", { name: "Update 9.9.9" }).count(), 0);
    await page.getByRole("button", { name: "About", exact: true }).click();
    await page.getByRole("dialog", { name: "About Factory Wizard" }).getByText("The Microsoft Store keeps this app up to date.").waitFor();
  } finally {
    delete process.env.FACTORY_WIZARD_UPDATE_URL;
    delete process.env.FACTORY_WIZARD_STORE;
    process.env.FACTORY_WIZARD_UPDATES = "off";
    await store.close();
    server.close();
  }
});

test(
  "the installed app on Mac or Linux finds tools on the login shell's PATH when it starts with a short one",
  { skip: !process.env.WIZARD_EXE || process.platform === "win32" },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "login-shell-"));
    mkdirSync(join(dir, "bin"));
    for (const tool of ["node", "npx", "git"]) writeFileSync(join(dir, "bin", tool), "#!/bin/sh\n", { mode: 0o755 });
    const shell = join(dir, "shell");
    writeFileSync(shell, `#!/bin/sh\necho "a shell banner"\necho __FACTORY_WIZARD_ENV__\necho "PATH=${join(dir, "bin")}"\necho __FACTORY_WIZARD_ENV__\n`);
    chmodSync(shell, 0o755);
    const short = await openWizard({ env: { PATH: "/nowhere", SHELL: shell } });
    try {
      const bar = short.page.getByRole("complementary", { name: "Setup" });
      await bar.getByText("GitHub CLI:").waitFor();
      for (const tool of ["Node:", "npx:", "git:"]) assert.equal(await bar.getByText(tool, { exact: true }).count(), 0, tool);
    } finally {
      await short.close();
    }
  },
);
