// Feature tests for opening Factory Wizard: the header lists the repo's projects, the Project page shows the picked one's settings, and the lead
// starts on the project's agent and answers in the chat, with the agent icon on its replies and a person icon on yours. Runs the real app with the fake agent; see test/feature/wizard.ts. The About window opens from the header. Without --repo it opens the last repo used.
// The page is safe: it loads from wizard://, has no Node, sees only send and onEvent from the preload, and its CSP blocks inline scripts and outside fetches.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openPage, openWizard, pickProject, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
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

test("picking a project shows its description, repos and thread settings on the Project page", async () => {
  const { page } = wizard;
  await pickProject(page);
  await openPage(page, "Project");
  await page.getByText("A demo project for feature tests.").waitFor();
  await page.getByText("example/demo (main)").waitFor();
  await page.getByText("New threads: ask me first.", { exact: false }).waitFor();
  await openPage(page, "Workbench");
});

test("the lead starts on the fake agent and answers a message", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  const box = page.getByRole("textbox", { name: "Message the lead" });
  await box.fill("hello there");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Done: hello there").waitFor();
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
