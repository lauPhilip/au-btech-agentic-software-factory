// Feature test for signing in without a project: the real Wizard runs on a repo with no projects and a fake agent that is not signed in.
// The Settings page lists the agent with its state and its sign-in button, and the Get started step points there.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { makeRepo, openPage, openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  const repo = makeRepo({ agents: { claude: { FAKE_SIGNED_IN: "no" } } });
  rmSync(join(repo, "factory/projects"), { recursive: true, force: true });
  wizard = await openWizard({ dir: repo });
});

after(() => wizard?.close());

test("with no project, the Settings page shows each agent with its sign-in", async () => {
  const { page } = wizard;
  await openPage(page, "Settings");
  const agent = page.getByRole("region", { name: "Agent claude" });
  await agent.getByText("Not signed in.").waitFor({ timeout: 60_000 });
  assert.ok(await agent.getByRole("button", { name: "Log in with Fake" }).isVisible());
  assert.ok(await agent.getByRole("button", { name: "Check again" }).isVisible());
});
