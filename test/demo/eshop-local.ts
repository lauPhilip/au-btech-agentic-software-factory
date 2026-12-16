// Simulated first agent task on eShopOnWeb with a small local model (#904, option 2): the same setup as test/demo/eshop.ts, but the "local"
// profile runs DEMO_MODEL (default qwen3:4b) through Ollama, and this script acts as an autopilot person. If the lead only answers in chat,
// it asks once for a thread. It starts the thread the lead offers, allows every ask, approves a proposal when one shows up, nudges an idle
// thread twice, then runs all checks. It never fails on what the model does; it writes summary.md (also printed to the log), screenshots and
// the Wizard's event logs to DEMO_SHOTS so a person can judge the run.
// Usage: DEMO_REPO=<adopted eShopOnWeb repo> npx tsx test/demo/eshop-local.ts. Needs npm run wizard:build, Ollama with the model, and .NET 8.
import { cpSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASK, askLead, startRun } from "./eshop-setup.ts";

const MODEL = process.env.DEMO_MODEL ?? "qwen3:4b";
const end = Date.now() + Number(process.env.DEMO_MINUTES ?? 120) * 60_000;
const IDLE = 3 * 60_000;
const { wizard, repo, shots, shot } = await startRun("local", {
  "agents.local.env.ANTHROPIC_MODEL": MODEL,
  agent_timeout_minutes: 30,
  max_threads: 1,
});
const { page } = wizard;
const notes: string[] = [`Model: ${MODEL}`];
const note = (line: string) => {
  notes.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
  console.log(line);
};

try {
  await askLead(page, ASK, 20 * 60_000);
  const asked = Date.now();
  note("Asked the lead");
  const card = page.locator(".card", { hasText: "Start a thread?" });
  const send = page.locator("wizard-lead").getByRole("button", { name: "Send", exact: true });
  let idle = 0;
  let nudged = false;
  for (const stop = asked + 45 * 60_000; !(await card.isVisible()); await page.waitForTimeout(5000)) {
    if (Date.now() > stop) throw new Error("The lead offered no thread in 45 minutes");
    idle = Date.now() - asked > 30_000 && (await send.isEnabled()) ? idle + 1 : 0;
    if (idle < 2 || nudged) continue;
    await shot("lead-answer");
    await askLead(page, "Start a thread for this.", 60_000);
    nudged = true;
    note(`Lead answered without a thread after ${Math.round((Date.now() - asked) / 60_000)} min; asked it to start one`);
  }
  await shot("start-card");
  await card.getByRole("button", { name: "Start", exact: true }).click();
  note(`Lead offered a thread after ${Math.round((Date.now() - asked) / 60_000)} min; started it`);
  const thread = page.getByRole("list", { name: "Threads" }).getByRole("button").first();
  await thread.waitFor({ timeout: 60_000 });
  await thread.click();
  const pane = page.getByRole("region", { name: "Thread", exact: true });
  const tab = (name: string) => pane.getByRole("tab", { name, exact: true }).click();
  let asks = 0;
  let approved = false;
  let nudges = 0;
  let quiet = Date.now();
  let lastProposalCheck = 0;
  while (Date.now() < end) {
    const allow = pane.getByRole("button", { name: "Allow", exact: true });
    if (await allow.isVisible()) {
      asks++;
      if (asks <= 5) await shot(`ask-${asks}`);
      await allow.click();
      quiet = Date.now();
      continue;
    }
    if (!approved && Date.now() - lastProposalCheck > 60_000) {
      lastProposalCheck = Date.now();
      await tab("Proposal");
      const approve = pane.getByRole("button", { name: "Approve", exact: true });
      if ((await approve.isVisible()) && (await approve.isEnabled())) {
        await shot("proposal");
        await approve.click();
        approved = true;
        quiet = Date.now();
        note("Approved the proposal");
      }
      await tab("Agent");
    }
    const follow = pane.getByRole("textbox", { name: "Follow up" });
    if (await follow.isDisabled()) quiet = Date.now();
    else if (Date.now() - quiet > IDLE) {
      if (nudges >= 2) break;
      nudges++;
      await shot(`idle-${nudges}`);
      await follow.fill(approved ? "Go on with the approved task, then commit." : "Go on. Write the proposal first.");
      await follow.press("Enter");
      note(`Thread idle for 3 minutes; nudge ${nudges}`);
      quiet = Date.now();
    }
    await page.waitForTimeout(5000);
  }
  note(`Stopped after ${asks} asks, ${nudges} nudges${Date.now() >= end ? ", out of time" : ""}`);
  await shot("thread-end");
  await tab("Diff and checks");
  await shot("diff");
  await pane.getByRole("button", { name: "Run all checks" }).click();
  await pane
    .getByRole("list", { name: "Checks" })
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor({ timeout: 15 * 60_000 })
    .catch(() => note("Checks did not finish in 15 minutes"));
  await shot("checks");
  notes.push("", "Thread text:", "", (await pane.innerText()).slice(-6000));
} catch (e) {
  note(`Run broke: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  notes.push("", "Page text:", "", (await page.innerText("body").catch(() => "")).slice(-4000));
  await page.screenshot({ path: join(shots, "error.png") }).catch(() => undefined);
} finally {
  await wizard.close();
  const logs = join(repo, ".factory/wizard");
  if (existsSync(logs)) cpSync(logs, join(shots, "wizard-logs"), { recursive: true, filter: (f) => !f.includes("worktrees") });
  writeFileSync(join(shots, "summary.md"), `# Local model run on eShopOnWeb\n\n${notes.join("\n")}\n`);
  console.log(notes.join("\n"));
}
console.log(`Saved the screenshots and summary in ${shots}`);
