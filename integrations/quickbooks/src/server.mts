// QuickBooks Online connector: our own MCP server, run on your machine. Read only; use a sandbox company.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { connect, TOOLS } from "./tools.mts";

await readServer("quickbooks", TOOLS, connect(process.env)).connect(new StdioServerTransport());
