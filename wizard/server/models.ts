// Local models for the Wizard: asks Ollama and LM Studio on this machine which models are installed, with their size,
// and marks the ones that need more memory than this machine has free.
import { freemem, totalmem } from "node:os";
import type { Hub } from "./hub.ts";

interface LocalModel {
  server: "ollama" | "lmstudio";
  id: string;
  bytes?: number;
  fits: boolean;
  reason?: string;
}

export interface LocalModels {
  ollama: boolean;
  lmstudio: boolean;
  models: LocalModel[];
  freeBytes: number;
  totalBytes: number;
}

type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

const GB = 1024 ** 3;
const SERVERS = { ollama: "http://localhost:11434/api/tags", lmstudio: "http://localhost:1234/v1/models" } as const;

async function ask(get: Fetch, url: string): Promise<unknown> {
  try {
    const response = await get(url);
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

function fit(bytes: number | undefined, free: number): Pick<LocalModel, "fits" | "reason"> {
  if (bytes === undefined || bytes * 1.2 <= free) return { fits: true };
  return { fits: false, reason: `needs about ${((bytes * 1.2) / GB).toFixed(1)} GB, ${(free / GB).toFixed(1)} GB free` };
}

export async function findLocalModels(
  get: Fetch = (url) => fetch(url, { signal: AbortSignal.timeout(1500) }),
  free = freemem(),
  total = totalmem(),
): Promise<LocalModels> {
  const [ollama, lmstudio] = (await Promise.all([ask(get, SERVERS.ollama), ask(get, SERVERS.lmstudio)])) as [
    { models?: { name: string; size?: number }[] } | undefined,
    { data?: { id: string }[] } | undefined,
  ];
  const models: LocalModel[] = [
    ...(ollama?.models ?? []).map((m) => ({ server: "ollama" as const, id: m.name, bytes: m.size, ...fit(m.size, free) })),
    ...(lmstudio?.data ?? []).map((m) => ({ server: "lmstudio" as const, id: m.id, ...fit(undefined, free) })),
  ];
  return { ollama: ollama !== undefined, lmstudio: lmstudio !== undefined, models, freeBytes: free, totalBytes: total };
}

export function registerModels(hub: Hub, find: () => Promise<LocalModels> = () => findLocalModels()): void {
  hub.on("models.get", (_e, reply) => void find().then((data) => reply({ type: "models", data })));
}
