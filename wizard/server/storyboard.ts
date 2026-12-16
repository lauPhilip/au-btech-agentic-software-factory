// Storyboards for proof (specs/proof): the verifier writes a short YAML file that opens a page, clicks, types and expects text. The Wizard
// starts the app with the screenshots start command, plays the steps in its own hidden window (the Play function is passed in, so this file
// has no Electron code), and saves a PNG after each step in the thread's evidence folder. A story passes only when every step did, and an
// expected text that never shows fails it, so the verifier cannot script around a defect. Steps: open <path>, click <text>,
// type { into: <label>, text: <text> }, expect <text>.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { serve, waitFree, waitUp, type ShotsConfig } from "./screenshots.ts";

export type Step = { open: string } | { click: string } | { type: { into: string; text: string } } | { expect: string };
export interface Story {
  page: string;
  width: number;
  steps: Step[];
}
export interface Frame {
  ok: boolean;
  note: string;
  png?: Buffer;
}
export type Play = (url: string, width: number, steps: Step[]) => Promise<Frame[]>;
export interface StoryRecord {
  file: string;
  ok: boolean;
  frames: { step: string; ok: boolean; note: string; path?: string; sha256?: string }[];
  error?: string;
}
export interface StoryJob {
  file: string;
  cwd: string;
  config: ShotsConfig;
  folder: string;
  play: Play;
}

const MAX_STEPS = 20;
const KINDS = ["open", "click", "type", "expect"];

export function stepText(step: Step): string {
  if ("open" in step) return `open ${step.open}`;
  if ("click" in step) return `click ${step.click}`;
  if ("type" in step) return `type ${step.type.text} into ${step.type.into}`;
  return `expect ${step.expect}`;
}

function readStep(raw: unknown, i: number): Step {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = Object.keys(r).find((k) => KINDS.includes(k));
  if (!kind || Object.keys(r).length !== 1) throw new Error(`step ${i + 1} must be one of open, click, type or expect`);
  if (kind === "type") {
    const t = r.type as { into?: unknown; text?: unknown };
    if (typeof t?.into !== "string" || typeof t.text !== "string") throw new Error(`step ${i + 1}: type needs into and text`);
    return { type: { into: t.into, text: t.text } };
  }
  if (typeof r[kind] !== "string" || !r[kind]) throw new Error(`step ${i + 1}: ${kind} needs text`);
  return { [kind]: r[kind] } as Step;
}

export function parseStory(text: string): Story {
  const raw = (parse(text) ?? {}) as { page?: unknown; width?: unknown; steps?: unknown };
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) throw new Error("a storyboard needs a list of steps");
  if (raw.steps.length > MAX_STEPS) throw new Error(`a storyboard has at most ${MAX_STEPS} steps`);
  const steps = raw.steps.map(readStep);
  if (!steps.some((s) => "expect" in s)) throw new Error("a storyboard needs at least one expect step");
  return { page: typeof raw.page === "string" ? raw.page : "/", width: Number(raw.width ?? 1280), steps };
}

export async function playStory(job: StoryJob): Promise<StoryRecord> {
  const name = job.file.replace(/^.*[\\/]/, "").replace(/\.ya?ml$/, "");
  let story: Story;
  try {
    story = parseStory(readFileSync(job.file, "utf8"));
  } catch (err) {
    return { file: job.file, ok: false, frames: [], error: (err as Error).message };
  }
  mkdirSync(job.folder, { recursive: true });
  await waitFree(job.config.url, job.config.waitSeconds);
  const stop = serve(job.config.start, job.cwd);
  try {
    await waitUp(job.config.url, job.config.waitSeconds);
    const played = await job.play(job.config.url + story.page, story.width, story.steps);
    const frames = story.steps.map((step, i) => {
      const f = played[i] ?? { ok: false, note: "not played" };
      const path = f.png ? join(job.folder, `story-${name}-${i + 1}.png`) : undefined;
      if (path && f.png) writeFileSync(path, f.png);
      const sha256 = f.png ? createHash("sha256").update(f.png).digest("hex") : undefined;
      return { step: stepText(step), ok: f.ok, note: f.note, ...(path ? { path, sha256 } : {}) };
    });
    return { file: job.file, ok: frames.every((f) => f.ok), frames };
  } catch (err) {
    return { file: job.file, ok: false, frames: [], error: (err as Error).message };
  } finally {
    stop();
  }
}
