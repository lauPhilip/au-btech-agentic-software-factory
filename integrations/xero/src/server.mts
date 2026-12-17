// Xero connector: our own MCP server, run on your machine. Use the demo company or a test organisation.
// Write tools stay off until XERO_WRITES is on in the Connect form.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { writesOn } from "../../_lib/write.mts";
import { connect, connectSend, TOOLS, WRITES } from "./tools.mts";

const writes = { tools: WRITES, send: connectSend(process.env), setting: "XERO_WRITES", on: writesOn(process.env, "XERO_WRITES") };
await readServer("xero", TOOLS, connect(process.env), writes).connect(new StdioServerTransport());
