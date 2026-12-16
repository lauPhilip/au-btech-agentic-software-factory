// Salesforce connector: our own MCP server, run on your machine. Read only; use a sandbox or Developer Edition org.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { connect, TOOLS } from "./tools.mts";

await readServer("salesforce", TOOLS, connect(process.env)).connect(new StdioServerTransport());
