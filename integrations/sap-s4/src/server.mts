// SAP S/4HANA connector: our own MCP server, run on your machine. Read only; use SAP's sandbox or a test system.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readServer } from "../../_lib/server.mts";
import { connect, TOOLS } from "./tools.mts";

await readServer("sap-s4", TOOLS, connect(process.env)).connect(new StdioServerTransport());
