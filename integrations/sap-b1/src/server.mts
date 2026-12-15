// SAP Business One connector: our own MCP server, run on your machine. Read only; use a test company database.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { connect, TOOLS } from "./tools.mts";

await readServer("sap-b1", TOOLS, connect(process.env)).connect(new StdioServerTransport());
