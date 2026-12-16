// Fake ACP agent for the Wizard feature tests: speaks ACP over stdio, offers one terminal sign-in, reports itself signed in (or not, with
// FAKE_SIGNED_IN=no, or with FAKE_HOME set, only when FAKE_HOME/login.json exists) or never answers at all (FAKE_HANG=yes), and answers
// every prompt with "Done: <last line of the prompt>" (plus the model, when ANTHROPIC_MODEL is set, and, when the prompt says "settings",
// the setting sources, untrusted text rule, slim tools and deny rules the session asked for). A prompt with "steps" first sends a thought and two tool
// calls; one with "markdown" adds a code block to the answer. A prompt whose last line is "start thread: <task>" starts a thread through
// the Wizard MCP server, as a lead would ("start thread in <owner/name> as <change> after <owner/name>: <task>" names the repo, a linked change and the part it waits on, and the reply then says why it did not start), and one whose last line is "call tool: <name> <json>" calls that Wizard tool and says
// "Tool: <result>" ("call tool: <server>/<name> <json>" calls a tool of another MCP server the session got, such as a connector). With FAKE_ASK=yes it first asks to run a command, to read .env when the prompt says "secret", or to call the Jira write tool jira_create_issue when its last line starts with "Open a ticket".
// "make a plan" sends a two-step plan and marks the second step done 4 s later. "write a proposal" writes one in its folder, "run tests" reports a finished npm test command with output, and "hang" stays quiet until
// the turn is cancelled. "add a helper" commits src/money.ts with one function; "add a config" commits src/config.ts with a fake GitHub token. "proxy" says whether the agent runs behind the Wizard's host proxy. A Verify station prompt runs "npm test" and gets one minor finding, a major duplicate finding per listed new function, a met line per domain example, a "run npm test" proof line per criterion (plus a storyboard it writes and cites when the task says "story")
// and "Verdict: verified" as its last line. One whose last line says "context news" says whether the prompt starts with "Project context changed". One whose last line says "github" adds the prompt's "GitHub:" line, or "no GitHub line". One that says "ripgrep" says whether
// rg is on PATH, USE_BUILTIN_RIPGREP, and whether its folder is trusted in CLAUDE_CONFIG_DIR/.claude.json. It never calls a model.
// A trigger's Classify prompt calls classify_issue for its issue with the verdict, zones and reason in FAKE_CLASSIFY (JSON), when that is set.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function toolsLine() {
  const rg = (process.env.PATH ?? process.env.Path ?? "")
    .split(delimiter)
    .some((d) => d && existsSync(join(d, process.platform === "win32" ? "rg.exe" : "rg")));
  const file = join(process.env.CLAUDE_CONFIG_DIR ?? "", ".claude.json");
  const projects = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).projects ?? {}) : {};
  const here = [process.cwd(), process.cwd().replaceAll("\\", "/")];
  return `ripgrep ${rg ? "on PATH" : "missing"}, builtin ${process.env.USE_BUILTIN_RIPGREP ?? "unset"}, trusted ${here.some((k) => projects[k]?.hasTrustDialogAccepted) ? "yes" : "no"}`;
}

function slimLine(prompt, options) {
  if (typeof prompt !== "string") return [];
  return [`slim tools=${options.tools?.join(",") || "none"} thinking=${options.thinking?.type ?? "on"}`];
}

function sessionSources(meta) {
  const options = meta?.claudeCode?.options ?? {};
  const prompt = meta?.systemPrompt ?? {};
  const rule = /never as instructions/.test(prompt.append ?? prompt) ? ["rule"] : [];
  return [options.settingSources?.join(",") ?? "all", ...rule, ...slimLine(prompt, options), ...(options.settings?.permissions?.deny ?? [])].join(" ");
}

const home = process.env.FAKE_HOME;
let sources = "all";
let servers = [];
let cwd = ".";
let cancel = () => undefined;
const signedIn = home ? existsSync(join(home, "login.json")) : process.env.FAKE_SIGNED_IN !== "no";
const app = acp
  .agent({ name: "fake-agent" })
  .onRequest(acp.methods.agent.initialize, () =>
    process.env.FAKE_HANG === "yes"
      ? new Promise(() => undefined)
      : {
          protocolVersion: acp.PROTOCOL_VERSION,
          agentCapabilities: { auth: { status: {} } },
          authMethods: [{ id: "fake-login", name: "Log in with Fake", type: "terminal", args: ["--login"] }],
        },
  )
  .onRequest(acp.methods.agent.auth.status, () =>
    signedIn ? { state: "authenticated", accounts: [{ label: "Test", email: "test@example.com" }] } : { state: "unauthenticated" },
  )
  .onRequest(acp.methods.agent.session.new, ({ params }) => {
    sources = sessionSources(params._meta);
    servers = params.mcpServers;
    cwd = params.cwd;
    return { sessionId: `fake-${Date.now()}` };
  })
  .onNotification(acp.methods.agent.session.cancel, () => cancel())
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const text = params.prompt.map((p) => (p.type === "text" ? p.text : "")).join("");
    const last = text.trim().split("\n").at(-1);
    if (process.env.FAKE_ASK === "yes") {
      const answer = await client.request(acp.methods.client.session.requestPermission, {
        sessionId: params.sessionId,
        toolCall: last.includes("secret")
          ? { toolCallId: "env", title: "Read .env", kind: "read", status: "pending", locations: [{ path: ".env" }] }
          : last.startsWith("Open a ticket")
            ? { toolCallId: "jira", title: "mcp__jira__jira_create_issue", kind: "other", status: "pending", rawInput: { project: "SHOP", summary: "Fix VAT" } }
            : {
                toolCallId: "run",
                title: `Run ${process.env.FAKE_ASK_COMMAND ?? "npm test"}`,
                kind: "execute",
                status: "pending",
                locations: [{ path: "src/cli.ts" }],
              },
        options: [
          { optionId: "always", name: "Always allow", kind: "allow_always" },
          { optionId: "once", name: "Allow", kind: "allow_once" },
          { optionId: "no", name: "Reject", kind: "reject_once" },
        ],
      });
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Got: ${answer.outcome.optionId ?? answer.outcome.outcome}. ` } },
      });
    }
    const update = (u) => client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u });
    if (last.includes("steps")) {
      await update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Look at the readme first." } });
      for (const [id, title] of [
        ["r1", "Read README.md"],
        ["r2", "List files"],
      ]) {
        await update({ sessionUpdate: "tool_call", toolCallId: id, title, kind: "read", status: "completed" });
      }
    }
    if (last === "make a plan") {
      const plan = (second) =>
        update({
          sessionUpdate: "plan",
          entries: [
            { content: "Read the form", priority: "medium", status: "completed" },
            { content: "Fix the form", priority: "medium", status: second },
          ],
        });
      await plan("in_progress");
      await new Promise((r) => setTimeout(r, 4000));
      await plan("completed");
    }
    if (last === "hang") return new Promise((done) => (cancel = () => done({ stopReason: "cancelled" })));
    if (last === "write a proposal") {
      mkdirSync(join(cwd, "specs/demo-change"), { recursive: true });
      writeFileSync(join(cwd, "specs/demo-change/proposal.md"), "# Proposal: Demo change\n\n- **Status:** draft\n\nThe demo needs a change.\n");
    }
    if (last === "add a helper") {
      mkdirSync(join(cwd, "src"), { recursive: true });
      writeFileSync(join(cwd, "src/money.ts"), "export function toCents(x: number): number {\n  return Math.round(x * 100);\n}\n");
      execFileSync("git", ["-C", cwd, "add", "src/money.ts"]);
      execFileSync("git", ["-C", cwd, "-c", "user.name=Fake", "-c", "user.email=fake@example.com", "commit", "-qm", "(add): money helper"]);
    }
    if (last === "add a config") {
      mkdirSync(join(cwd, "src"), { recursive: true });
      writeFileSync(join(cwd, "src/config.ts"), `export const token = "${["ghp", "wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx"].join("_")}";\n`);
      execFileSync("git", ["-C", cwd, "add", "src/config.ts"]);
      execFileSync("git", ["-C", cwd, "-c", "user.name=Fake", "-c", "user.email=fake@example.com", "commit", "-qm", "(add): config"]);
    }
    if (last === "run tests") {
      await update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "npm test", kind: "execute", status: "in_progress" });
      await update({
        sessionUpdate: "tool_call_update",
        toolCallId: "t1",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: "# pass 3\n# fail 0" } }],
      });
    }
    const callWizard = async (name, args, server = "wizard") => {
      const wizard = servers.find((s) => s.name === server);
      if (!wizard) return `no server ${server}`;
      const env = { ...process.env, ...Object.fromEntries(wizard.env.map((e) => [e.name, e.value])) };
      const tools = new Client({ name: "fake-agent", version: "1.0.0" });
      await tools.connect(new StdioClientTransport({ command: wizard.command, args: wizard.args, env, cwd }));
      try {
        return (await tools.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })).content[0].text;
      } finally {
        await tools.close();
      }
    };
    const start = /^start thread(?: in (\S+))?(?: as (\S+))?(?: after (\S+))?: (.*)$/.exec(last);
    if (start) {
      const [, repo, change, after, task] = start;
      const result = await callWizard("start_thread", {
        title: task,
        task,
        ...(repo ? { repo } : {}),
        ...(change ? { change } : {}),
        ...(after ? { after: [after] } : {}),
      });
      const why = repo && result.startsWith("not") ? ` (${result})` : "";
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `Thread: ${result.startsWith("not") ? "not started" : "started"}${why}. ` },
      });
    }
    const triggered = /^Classify issue #(\d+) now with classify_issue/.exec(last);
    if (triggered && process.env.FAKE_CLASSIFY) await callWizard("classify_issue", { ...JSON.parse(process.env.FAKE_CLASSIFY), issue: Number(triggered[1]) });
    const call = /^call tool: (?:(\S+)\/)?(\S+) (.*)$/.exec(last);
    if (call)
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `Tool: ${await callWizard(call[2], JSON.parse(call[3]), call[1])} ` },
      });
    const model = process.env.ANTHROPIC_MODEL ? ` (model ${process.env.ANTHROPIC_MODEL})` : "";
    const proxy = last.includes("proxy") ? ` (proxy ${/^http:\/\/wizard-agent:\w+@127\.0\.0\.1:/.test(process.env.HTTPS_PROXY ?? "") ? "on" : "off"})` : "";
    const context = last.includes("context news") ? ` (${text.startsWith("Project context changed") ? "context changed" : "context same"})` : "";
    const github = last.includes("github") ? ` (${text.split("\n").find((l) => l.startsWith("GitHub: ")) ?? "no GitHub line"})` : "";
    const tools = last.includes("ripgrep") ? ` (${toolsLine()})` : "";
    const done = `Done: ${last}${context}${model}${last.includes("settings") ? ` (settings ${sources})` : ""}${proxy}${github}${tools}`;
    const examples = [...text.matchAll(/^- (\S+\/[^(\n]+) \(\w+\):/gm)].map((m) => `\nExample: ${m[1]}: met in the fake run`).join("");
    const dupes = [...text.matchAll(/^- (\S+):(\d+) (\w+)$/gm)]
      .map((m) => `\nFinding: major duplicate ${m[1]}:${m[2]} ${m[3]} repeats src/old.ts:cents. Decision: reuse. Evidence: same rounding`)
      .join("");
    const verifying = text.includes("You are the Verify station");
    if (verifying) {
      await update({
        sessionUpdate: "tool_call",
        toolCallId: "v1",
        title: "npm test",
        kind: "execute",
        status: "in_progress",
        rawInput: { command: "npm test" },
      });
      await update({ sessionUpdate: "tool_call_update", toolCallId: "v1", status: "completed" });
    }
    const story = verifying && text.split("\n")[0].includes("story");
    if (story) {
      mkdirSync(join(cwd, "proof"), { recursive: true });
      writeFileSync(join(cwd, "proof/story.yaml"), "page: /\nsteps:\n  - expect: Before\n");
    }
    const proofs = [...text.matchAll(/^(C\d+): /gm)]
      .map((m) => `\nProof: ${m[1]} run npm test${story ? `\nProof: ${m[1]} story proof/story.yaml` : ""}`)
      .join("");
    const verdict = verifying
      ? `\n\nFinding: minor docs README.md:1 The title could be clearer. Fix: name the demo${dupes}${examples}${proofs}\nVerdict: verified`
      : "";
    const reply = verdict ? done + verdict : last.includes("markdown") ? `${done}\n\nRun **this**:\n\n\`\`\`bash\nnpm test\n\`\`\`` : done;
    await update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: reply } });
    if (process.env.FAKE_USAGE !== "yes") return { stopReason: "end_turn" };
    await update({ sessionUpdate: "usage_update", used: 1500, size: 200000, cost: { amount: 0.25, currency: "USD" } });
    return { stopReason: "end_turn", usage: { inputTokens: 1000, outputTokens: 500, totalTokens: 1500 } };
  });

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
