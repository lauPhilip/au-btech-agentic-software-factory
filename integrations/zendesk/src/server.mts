// Zendesk connector: our own MCP server, run on your machine. Use a sandbox or trial account.
// Write tools stay off until ZENDESK_WRITES is on in the Connect form.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { writesOn } from "../../_lib/write.mts";
import { connect, connectSend, TOOLS, WRITES } from "./tools.mts";

const writes = { tools: WRITES, send: connectSend(process.env), setting: "ZENDESK_WRITES", on: writesOn(process.env, "ZENDESK_WRITES") };
await readServer("zendesk", TOOLS, connect(process.env), writes).connect(new StdioServerTransport());
