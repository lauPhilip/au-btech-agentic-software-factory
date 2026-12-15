// Jira and Confluence connector: our own MCP server, run on your machine. Read only; use a test site or a bot user with project-only rights.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { connect, TOOLS } from "./tools.mts";

await readServer("jira", TOOLS, connect(process.env)).connect(new StdioServerTransport());
