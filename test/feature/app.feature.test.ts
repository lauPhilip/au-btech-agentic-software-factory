// Feature tests for opening Factory Wizard: the window shows the repo's projects, picking one shows its settings, and the lead
// starts on the project's agent and answers in the chat. Runs the real app with the fake agent; see test/feature/wizard.ts. The About window opens from the header. Without --repo it opens the last repo used.
// The page is safe: it loads from wizard://, has no Node, sees only send and onEvent from the preload, and its CSP blocks inline scripts and outside fetches.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  wizard = await openWizard();
});

after(async () => {
  await wizard?.close();
});

test("the window opens on the repo and lists its projects", async () => {
  const { page, repo } = wizard;
  assert.equal(await page.title(), "Factory Wizard");
  await page.getByRole("list", { name: "Projects" }).getByRole("button", { name: "demo" }).waitFor();
  assert.equal(await page.locator(".appbar").getByText(repo).count(), 0);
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
    return { require: typeof w.require, process: typeof w.process, bridge: Object.keys(w.wizard as object).sort(), injected: w.injected ?? false, violated: violated.sort() };
  });
  assert.deepEqual(seen, { require: "undefined", process: "undefined", bridge: ["onEvent", "send"], injected: false, violated: ["connect-src", "script-src-elem"] });
});

test("picking a project shows its description, repos and thread settings", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "demo", exact: true }).click();
  await page.getByText("A demo project for feature tests.").waitFor();
  await page.getByText("example/demo (main)").waitFor();
  await page.getByText("New threads: ask me first.", { exact: false }).waitFor();
});

test("the lead starts on the fake agent and answers a message", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  const box = page.getByRole("textbox", { name: "Message the lead" });
  await box.fill("hello there");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Done: hello there").waitFor();
  await page.getByText(/Lead · .*claude/).waitFor();
});

test("About shows the version and links, and Escape closes it", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "About", exact: true }).click();
  const box = page.getByRole("dialog", { name: "About Factory Wizard" });
  await box.getByText(/Factory Wizard \d+\.\d+\.\d+/).waitFor();
  await box.getByRole("link", { name: "Report a bug" }).waitFor();
  await page.keyboard.press("Escape");
  await box.waitFor({ state: "detached" });
});

test("without --repo, from a folder that is not a factory repo, the window opens the last repo used", async () => {
  const last = await openWizard({ start: "recent" });
  try {
    await last.page.getByRole("list", { name: "Projects" }).getByRole("button", { name: "demo" }).waitFor();
  } finally {
    await last.close();
  }
});
