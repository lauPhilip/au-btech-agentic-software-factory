// Simulated first agent task on eShopOnWeb (#904): opens the real Factory Wizard on a repo that already has the factory copied in, with the scripted
// agent playing test/demo/eshop.json, and clicks through it like a person: ask the lead, start the thread, approve the proposal, allow the test edit
// and dotnet test, then run all checks. It saves a screenshot per step in DEMO_SHOTS and fails if any step does not show up, printing what the
// thread said (with the failing command's error lines) when dotnet test fails.
// eShop's Web project fetches client libraries from cdnjs when it builds, so the run adds that host to agent_hosts, as an adopter would.
// On Windows the Wizard keeps the real APPDATA: in a fresh one, parallel NuGet restores race to write NuGet.Config and break it.
// Usage: DEMO_REPO=<adopted eShopOnWeb repo> npx tsx test/demo/eshop.ts. Needs npm run wizard:build first, and the .NET 8 SDK for dotnet test.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseDocument } from "yaml";
import { openWizard, pickProject, tellLead } from "../feature/wizard.ts";
import { DEFAULT_CONFIG } from "../../wizard/server/config.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const repo = resolve(process.env.DEMO_REPO ?? "");
const shots = resolve(process.env.DEMO_SHOTS ?? join(ROOT, ".factory/demo/eshop"));
const project =
  "version: 1\nname: eshop\ndescription: eShopOnWeb, an ASP.NET Core web shop nobody has changed since January 2025.\nrepos:\n  - github: dotnet-architecture/eShopOnWeb\n    main: true\nthreads:\n  approval: ask\n  workspace: local\n";
const context =
  "eShopOnWeb: ASP.NET Core 8. Domain code in src/ApplicationCore has no owner left. Tests in tests/UnitTests use xUnit. Run them with dotnet test.\n";
const LONG = 15 * 60_000;

if (!process.env.DEMO_REPO) throw new Error("Set DEMO_REPO to a repo that has the factory copied in");
const yaml = parseDocument(readFileSync(join(repo, "factory/wizard.yaml"), "utf8"));
yaml.set("agent", "claude");
yaml.setIn(["agents", "claude", "command"], "node");
yaml.setIn(["agents", "claude", "args"], [join(ROOT, "test/demo/demo-agent.mjs")]);
yaml.setIn(["agents", "claude", "env"], { DEMO_STORY: join(ROOT, "test/demo/eshop.json") });
yaml.set("agent_hosts", [...(DEFAULT_CONFIG.agentHosts ?? []), "cdnjs.cloudflare.com", "api.cdnjs.com"]);
writeFileSync(join(repo, "factory/wizard.yaml"), yaml.toString());
mkdirSync(join(repo, "factory/projects/eshop"), { recursive: true });
writeFileSync(join(repo, "factory/projects/eshop/project.yaml"), project);
writeFileSync(join(repo, "factory/projects/eshop/context.md"), context);
const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=demo", "-c", "user.email=demo@example.com", ...args]);
git("add", "factory/wizard.yaml", "factory/projects/eshop");
git("commit", "-qm", "(add): eShop project for Factory Wizard", "-m", "Co-authored-by: eShop Owner <owner@example.com>");

mkdirSync(shots, { recursive: true });
const wizard = await openWizard({ dir: repo, env: process.env.APPDATA ? { APPDATA: process.env.APPDATA } : {} });
const { page } = wizard;
let n = 0;
const shot = async (name: string) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, `${String(++n).padStart(2, "0")}-${name}.png`) });
  console.log(`step ${n}: ${name}`);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await pickProject(page, "eshop");
  await shot("project");
  await tellLead(page, "Basket totals are untested for empty baskets. Pin down what the code does today before anyone changes it.", "eshop");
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
console.log(`Saved ${n} screenshots in ${shots}`);
