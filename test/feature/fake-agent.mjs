// Fake ACP agent for the Wizard feature tests: speaks ACP over stdio, offers one terminal sign-in, reports itself signed in (or not, with
// FAKE_SIGNED_IN=no, or with FAKE_HOME set, only when FAKE_HOME/login.json exists) or never answers at all (FAKE_HANG=yes), and answers
// every prompt with "Done: <last line of the prompt>". A prompt with "steps" first sends a thought and two tool calls; one with "markdown"
// adds a code block to the answer. It never calls a model.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

const home = process.env.FAKE_HOME;
const signedIn = home ? existsSync(join(home, "login.json")) : process.env.FAKE_SIGNED_IN !== "no";
const app = acp
  .agent({ name: "fake-agent" })
  .onRequest(acp.methods.agent.initialize, () => (process.env.FAKE_HANG === "yes" ? new Promise(() => undefined) : {
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { auth: { status: {} } },
    authMethods: [{ id: "fake-login", name: "Log in with Fake", type: "terminal", args: ["--login"] }],
  }))
  .onRequest(acp.methods.agent.auth.status, () => (signedIn ? { state: "authenticated", accounts: [{ label: "Test", email: "test@example.com" }] } : { state: "unauthenticated" }))
  .onRequest(acp.methods.agent.session.new, () => ({ sessionId: `fake-${Date.now()}` }))
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const text = params.prompt.map((p) => (p.type === "text" ? p.text : "")).join("");
    const last = text.trim().split("\n").at(-1);
    const update = (u) => client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u });
    if (last.includes("steps")) {
      await update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Look at the readme first." } });
      for (const [id, title] of [["r1", "Read README.md"], ["r2", "List files"]]) {
        await update({ sessionUpdate: "tool_call", toolCallId: id, title, kind: "read", status: "completed" });
      }
    }
    const reply = last.includes("markdown") ? `Done: ${last}\n\nRun **this**:\n\n\`\`\`bash\nnpm test\n\`\`\`` : `Done: ${last}`;
    await update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: reply } });
    return { stopReason: "end_turn" };
  });

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
