// Event log for the Wizard: one JSON line per prompt, update, permission decision, stop and check result, in .factory/wizard/<session>.jsonl. It never leaves the machine.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export type Log = (session: string, type: string, data: unknown) => void;

export function fileLog(repo: string): Log {
  const dir = join(repo, ".factory/wizard");
  mkdirSync(dir, { recursive: true });
  return (session, type, data) => {
    appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), type, data })}\n`);
  };
}

export const noLog: Log = () => undefined;
