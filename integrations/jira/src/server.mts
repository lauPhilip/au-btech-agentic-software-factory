// Jira and Confluence connector: our own MCP server, run on your machine. Use a test site or a bot user with project-only rights.
// Write tools stay off until JIRA_WRITES is on in the Connect form.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { writesOn } from "../../_lib/write.mts";
import { connect, connectSend, TOOLS, WRITES } from "./tools.mts";

const writes = { tools: WRITES, send: connectSend(process.env), setting: "JIRA_WRITES", on: writesOn(process.env, "JIRA_WRITES") };
await readServer("jira", TOOLS, connect(process.env), writes).connect(new StdioServerTransport());
