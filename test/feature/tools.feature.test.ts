// Feature test for the lead's thread tools: the fake lead calls each Wizard tool through the real MCP server, as a model would, and the
// answers and the threads column must agree. It lists and reads a thread, sends it a follow-up, reads the project context with its context file and stops the thread as done.
// A thread gets only the context items the lead names, and the running lead hears once when the context changed.
// A thread started for the propose station runs on that station's agent.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, pickProject, startThread, tellLead, wizardYaml, type Wizard } from "./wizard.ts";

const ok = JSON.stringify(`"${process.execPath}" -e ""`);
let wizard: Wizard;
let id = "";

before(async () => {
  const project =
    "version: 1\nname: demo\ndescription: A demo project for feature tests.\nrepos: [{ github: example/demo, main: true }]\ncontext_files: [rules/team.md]\nthreads: { approval: auto, workspace: local }\n";
  const files = { "factory/projects/demo/project.yaml": project, "rules/team.md": "Team rule: small pull requests.\n" };
  wizard = await openWizard({
    approval: "auto",
    files: {
      ...files,
      "factory/wizard.yaml": `${wizardYaml({ claude: {}, planner: {} })}stations: { propose: planner }\nchecks:\n  - { name: lint, run: ${ok}, related: ${ok} }\n`,
    },
  });
  await pickProject(wizard.page);
});

after(async () => {
  await wizard?.close();
});

async function call(tool: string, args: object = {}): Promise<string> {
  const { page } = wizard;
  const before = await page.getByText(/^Tool: /).count();
  await tellLead(page, `call tool: ${tool} ${JSON.stringify(args)}`);
  const answer = page.getByText(new RegExp(`Done: call tool: ${tool} `)).last();
  for (let i = 0; i < 120 && (await page.getByText(/^Tool: /).count()) === before; i++) await page.waitForTimeout(250);
  return answer.innerText();
}

test("list_threads and read_thread show the thread the lead started", async () => {
  await startThread(wizard.page, "Tidy the readme");
  const list = await call("list_threads");
  const [thread] = JSON.parse(/Tool: (\[.*\]) Done:/.exec(list)?.[1] ?? "[]") as { id: string; branch: string; state: string }[];
  id = thread.id;
  assert.match(thread.branch, /^wizard\/tidy-the-readme/);
  const read = await call("read_thread", { id });
  assert.match(read, new RegExp(`"id":"${id}"`));
  assert.match(read, /"state":"idle","said":"Done: Tidy the readme/);
});

test("message_thread sends a follow-up the thread's agent answers", async () => {
  assert.match(await call("message_thread", { id, text: "add a title" }), /^Tool: sent /);
  await wizard.page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /Tidy the readme/ })
    .click();
  await wizard.page.getByRole("region", { name: "Thread" }).getByText("Done: add a title").waitFor();
});

test("read_context gives the project context, and stop_thread with done closes the thread", async () => {
  assert.match(await call("read_context"), /Team rule: small pull requests\. Done: call tool: read_context/);
  assert.match(await call("stop_thread", { id, done: true }), /^Tool: done and closed /);
  await wizard.page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /Tidy the readme/ })
    .getByText("done")
    .waitFor();
});

test("a thread gets only the context items the lead names", async () => {
  const started = await call("start_thread", { title: "Follow the team rule", task: "Follow the team rule.", context: ["rules/team.md"] });
  const thread = JSON.parse(/Tool: (\{.*?\}) Done:/.exec(started)?.[1] ?? "{}") as { id: string };
  for (let i = 0; i < 120 && !(await call("read_thread", { id: thread.id })).includes("Done: Team rule"); i++) await wizard.page.waitForTimeout(250);
  assert.match(await call("read_thread", { id: thread.id }), /"said":"Done: Team rule: small pull requests\./);
  assert.match(await call("start_thread", { title: "Peek", task: "Peek.", context: ["nope.md"] }), /not started: no context item "nope.md"/);
});

test("the running lead hears once that the project context changed", async () => {
  const { page } = wizard;
  await tellLead(page, "context news one");
  await page.getByText("Done: context news one (context same)").waitFor();
  mkdirSync(join(wizard.repo, "factory/projects/demo/notes"), { recursive: true });
  writeFileSync(join(wizard.repo, "factory/projects/demo/notes/freeze.md"), "Code freeze on Friday.\n");
  await tellLead(page, "context news two");
  await page.getByText("Done: context news two (context changed)").waitFor();
  await tellLead(page, "context news three");
  await page.getByText("Done: context news three (context same)").waitFor();
});

test("a thread started for the propose station runs on the station's agent", async () => {
  assert.match(await call("start_thread", { title: "Write the plan", task: "Write the plan.", station: "propose" }), /^Tool: \{"id":/);
  await wizard.page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /Write the plan/ })
    .click();
  await wizard.page
    .getByRole("region", { name: "Thread" })
    .getByRole("heading", { name: /Write the plan · planner/ })
    .waitFor();
});
