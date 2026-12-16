// Xero connector: our own MCP server, run on your machine. Read only; use the demo company or a test organisation.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { connect, TOOLS } from "./tools.mts";

await readServer("xero", TOOLS, connect(process.env)).connect(new StdioServerTransport());
