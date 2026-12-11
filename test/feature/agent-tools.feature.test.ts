// Feature test for what the Wizard gives a Claude agent beside its login: the ripgrep that ships with the Wizard first on PATH, with
// USE_BUILTIN_RIPGREP=0, and the repo recorded as trusted in the Wizard's own CLAUDE_CONFIG_DIR. Without them Claude Code warns
// "Ripgrep is not available" and "folder is not trusted" on every start. The fake agent reports what it sees.
import { after, before, test } from "node:test";
import { FAKE_AGENT, openWizard, tellLead, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  const yaml = `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(FAKE_AGENT)}], home_env: CLAUDE_CONFIG_DIR, env: { USE_BUILTIN_RIPGREP: "" } }\nevent_log: off\n`;
  wizard = await openWizard({ files: { "factory/wizard.yaml": yaml } });
});

after(async () => {
  await wizard?.close();
});

test("the lead's Claude agent finds ripgrep on PATH and its repo trusted in the Wizard's own login folder", async () => {
  await tellLead(wizard.page, "check ripgrep and trust");
  await wizard.page.getByText("Done: check ripgrep and trust (ripgrep on PATH, builtin 0, trusted yes)").waitFor();
});
