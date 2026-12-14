// Autonomy modes from factory/autonomy.yaml (ADR-0005): each zone is manual or auto, or closed to agents. A zone with no mode is manual.
// strictestMode gives the mode for a set of changed files: manual wins over auto.
import { existsSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { parse } from "yaml";

export type Mode = "manual" | "auto";
export type AutonomyZone = { name: string; paths: string[]; mode?: Mode; closed?: boolean };
export type AutonomyFile = { default_mode?: Mode; zones?: AutonomyZone[] };

export function modeOf(zone: { mode?: Mode }): Mode {
  return zone.mode ?? "manual";
}

export function readAutonomyFile(repo: string): AutonomyFile {
  const path = join(repo, "factory/autonomy.yaml");
  return existsSync(path) ? ((parse(readFileSync(path, "utf8")) ?? {}) as AutonomyFile) : {};
}

export function strictestMode(map: AutonomyFile, files: string[]): { mode: Mode; zone: string } {
  const fallback = { mode: map.default_mode ?? "manual", zone: "default" };
  const each = files.map((f) => {
    const hits = (map.zones ?? []).filter((z) => z.paths.some((p) => matchesGlob(f, p)));
    const manual = hits.find((z) => modeOf(z) === "manual");
    const hit = manual ?? hits[0];
    return hit ? { mode: modeOf(hit), zone: hit.name } : fallback;
  });
  return each.find((e) => e.mode === "manual") ?? each[0] ?? { mode: "auto", zone: "none" };
}
