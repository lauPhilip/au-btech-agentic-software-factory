// Simulated first agent task on eShopOnWeb (#904): opens the real Factory Wizard on a repo that already has the factory copied in, with the scripted
// agent playing test/demo/eshop.json, and clicks through it like a person: ask the lead, start the thread, approve the proposal, allow the test edit
// and dotnet test, then run all checks. It saves a screenshot per step in DEMO_SHOTS and fails if any step does not show up, printing what the
// thread said (with the failing command's error lines) when dotnet test fails.
// Usage: DEMO_REPO=<adopted eShopOnWeb repo> npx tsx test/demo/eshop.ts. Needs npm run wizard:build first, and the .NET 8 SDK for dotnet test.
import { join } from "node:path";
import { tellLead } from "../feature/wizard.ts";
import { ASK, ROOT, startRun } from "./eshop-setup.ts";

const LONG = 15 * 60_000;
const { wizard, shots, shot } = await startRun("claude", {
  "agents.claude.command": "node",
  "agents.claude.args": [join(ROOT, "test/demo/demo-agent.mjs")],
  "agents.claude.env": { DEMO_STORY: join(ROOT, "test/demo/eshop.json") },
});
const { page } = wizard;

try {
  await tellLead(page, ASK, "eshop");
  const card = page.locator(".card", { hasText: "Start a thread?" });
  await card.waitFor({ timeout: 60_000 });
  await shot("start-card");
  await card.getByRole("button", { name: "Start", exact: true }).click();
  const thread = page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /Pin down TotalItems/ });
  await thread.waitFor({ timeout: 60_000 });
  await thread.click();
  const pane = page.getByRole("region", { name: "Thread", exact: true });
  await pane.getByText(/Proposal ready in specs\/basket-total-items/).waitFor({ timeout: 60_000 });
  await shot("proposal-written");
  await pane.getByRole("tab", { name: "Proposal" }).click();
  await pane.getByText("specs/basket-total-items/proposal.md").waitFor();
  await shot("proposal-tab");
  await pane.getByRole("textbox", { name: "Note" }).fill("Fine, tests only.");
  await pane.getByRole("button", { name: "Approve", exact: true }).click();
  await pane.getByRole("tab", { name: "Agent" }).click();
  const allow = pane.getByRole("button", { name: "Allow", exact: true });
  await allow.waitFor({ timeout: 60_000 });
  await shot("ask-edit-test");
  await allow.click();
  await pane
    .getByText(/Run dotnet test/)
    .last()
    .waitFor({ timeout: 60_000 });
  await allow.waitFor({ timeout: 60_000 });
  await shot("ask-dotnet-test");
  await allow.click();
  await pane.getByText(/^Done\. Two new cases/).waitFor({ timeout: LONG });
  await shot("thread-done");
  const said = await pane.innerText();
  const passed = /dotnet test .* passed\./.test(said);
  await pane.getByRole("tab", { name: "Diff and checks" }).click();
  await pane
    .getByRole("list", { name: "Changed files" })
    .getByText(/BasketTotalItems\.cs/)
    .waitFor({ timeout: 60_000 });
  await shot("diff");
  await pane.getByRole("button", { name: "Run all checks" }).click();
  await pane
    .getByRole("list", { name: "Checks" })
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor({ timeout: LONG });
  await shot("checks");
  if (!passed) throw new Error(`dotnet test did not pass in the thread. The thread said:\n${said.slice(-3000)}`);
} catch (e) {
  await page.screenshot({ path: join(shots, "error.png") }).catch(() => undefined);
  throw e;
} finally {
  await wizard.close();
}
console.log(`Saved the screenshots in ${shots}`);
