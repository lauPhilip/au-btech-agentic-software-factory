// e-conomic connector: our own MCP server, run on your machine. It reads the two tokens from the environment and calls only
// restapi.e-conomic.com. Use a sandbox or demo agreement, never live books. Write tools stay off until ECONOMIC_WRITES is on.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { writesOn } from "../../_lib/write.mts";
import { makeClient, tokensFrom } from "./api.mts";
import { connectSend, createServer, WRITES } from "./tools.mts";

const writes = { tools: WRITES, send: connectSend(process.env), setting: "ECONOMIC_WRITES", on: writesOn(process.env, "ECONOMIC_WRITES") };
await createServer(makeClient(tokensFrom(process.env)), writes).connect(new StdioServerTransport());
