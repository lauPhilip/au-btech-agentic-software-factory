// e-conomic connector: our own MCP server, run on your machine. It reads the two tokens from the environment and calls only
// restapi.e-conomic.com. Use a sandbox or demo agreement, never live books.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { makeClient, tokensFrom } from "./api.mts";
import { createServer } from "./tools.mts";

await createServer(makeClient(tokensFrom(process.env))).connect(new StdioServerTransport());
