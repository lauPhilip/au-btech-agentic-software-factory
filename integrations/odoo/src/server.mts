// Odoo connector: our own MCP server, run on your machine. Use a test database.
// Write tools stay off until ODOO_WRITES is on in the Connect form.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { writesOn } from "../../_lib/write.mts";
import { connect, connectSend, TOOLS, WRITES } from "./tools.mts";

const writes = { tools: WRITES, send: connectSend(process.env), setting: "ODOO_WRITES", on: writesOn(process.env, "ODOO_WRITES") };
await readServer("odoo", TOOLS, connect(process.env), writes).connect(new StdioServerTransport());
