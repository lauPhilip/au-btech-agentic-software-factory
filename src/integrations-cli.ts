// The `factory integrations` commands: add a connector to the agent configuration, verify it against connector.yaml, make a new one from a
// template, or serve a script connector's tools.yaml over MCP. A script connector is verified from tools.yaml, without starting it.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadConnector } from "./checks/connectors.js";
import { checkContract, compareTools } from "./checks/contract.js";
import type { Violation } from "./checks/commits.js";
import { addIntegration, newIntegration } from "./integrations.js";
import { readScriptTools } from "./scripts.js";
import { serveScripts } from "./scripts-server.js";

type Report = (name: string, violations: Violation[]) => void;

async function verify(name: string): Promise<Violation[]> {
  const source = `integrations/${name}/connector.yaml`;
  if (!existsSync(`integrations/${name}/tools.yaml`)) return checkContract(loadConnector(name), source);
  try {
    return compareTools(
      loadConnector(name),
      readScriptTools(resolve("integrations", name)).map((t) => t.name),
      source,
    );
  } catch (err) {
    return [{ sha: source, rule: "connector-contract", detail: (err as Error).message }];
  }
}

export async function integrations(action: string | undefined, name: string | undefined, template: string | undefined, report: Report): Promise<boolean> {
  if (!["add", "verify", "new", "serve"].includes(action ?? "") || !name) return false;
  if (action === "new") {
    const problems = newIntegration(name, template);
    for (const p of problems) console.error(`✗ ${name}: ${p}`);
    if (problems.length > 0) process.exit(1);
    console.log(
      `✓ ${name}: made integrations/${name}/ from the ${template ?? "typescript"} template. Fill in connector.yaml, then run integrations verify ${name}`,
    );
    return true;
  }
  if (!existsSync(`integrations/${name}/connector.yaml`)) {
    console.error(`✗ no connector module at integrations/${name}/connector.yaml`);
    process.exit(1);
  }
  if (action === "serve") {
    await serveScripts(resolve("integrations", name));
    return true;
  }
  if (action === "verify") {
    report(`contract ${name}`, await verify(name));
    return true;
  }
  const problems = addIntegration(name);
  for (const p of problems) console.error(`✗ ${name}: ${p}`);
  if (problems.length > 0) process.exit(1);
  console.log(`✓ ${name}: added to .mcp.json and factory/permissions.json`);
  return true;
}
