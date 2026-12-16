// Tests for storyboards (specs/proof): parsing the verifier's YAML, and playing it against the app started with the screenshots
// command, with a shot per step. The player is a fake here; test/feature/verify.feature.test.ts plays one in the Wizard's real window.
// A new file because storyboards are a new module and test/verify.test.ts is at the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseStory, playStory, stepText, type Play } from "../wizard/server/storyboard.ts";

test("a storyboard needs steps, known kinds and at least one expect", () => {
  const story = parseStory('page: /refunds\nwidth: 800\nsteps:\n  - click: Refund\n  - type: { into: Amount, text: "10" }\n  - expect: Refund sent\n');
  assert.deepEqual(story, { page: "/refunds", width: 800, steps: [{ click: "Refund" }, { type: { into: "Amount", text: "10" } }, { expect: "Refund sent" }] });
  assert.deepEqual(story.steps.map(stepText), ["click Refund", "type 10 into Amount", "expect Refund sent"]);
  assert.equal(parseStory("steps:\n  - expect: Hi\n").page, "/");
  assert.throws(() => parseStory("page: /"), /needs a list of steps/);
  assert.throws(() => parseStory("steps:\n  - click: Go\n"), /at least one expect/);
  assert.throws(() => parseStory("steps:\n  - hover: Go\n"), /step 1 must be one of/);
  assert.throws(() => parseStory("steps:\n  - type: { into: A }\n"), /type needs into and text/);
  assert.throws(() => parseStory(`steps:\n${"  - expect: x\n".repeat(21)}`), /at most 20 steps/);
});

test("playing a story starts the app, saves a shot per step, and fails when a step fails", async () => {
  const dir = mkdtempSync(join(tmpdir(), "story-"));
  const port = 21000 + Math.floor(Math.random() * 20000);
  writeFileSync(join(dir, "serve.mjs"), `import { createServer } from "node:http"; createServer((_q, s) => s.end("hi")).listen(${port});\n`);
  writeFileSync(join(dir, "good.yaml"), "page: /a\nsteps:\n  - click: Go\n  - expect: Done\n");
  writeFileSync(join(dir, "bad.yml"), "steps: []\n");
  const config = { start: `"${process.execPath}" serve.mjs`, url: `http://127.0.0.1:${port}`, pages: ["/"], widths: [800], ui: [], waitSeconds: 20 };
  const seen: string[] = [];
  const play =
    (fail: boolean): Play =>
    async (url, width, steps) => {
      seen.push(`${url} ${width} ${steps.length} ${await (await fetch(url)).text()}`);
      return [
        { ok: true, note: "clicked", png: Buffer.from("PNG1") },
        { ok: !fail, note: fail ? '"Done" never showed' : "shown", png: Buffer.from("PNG2") },
      ];
    };
  const folder = join(dir, "evidence");
  const good = await playStory({ file: join(dir, "good.yaml"), cwd: dir, config, folder, play: play(false) });
  assert.equal(good.ok, true);
  assert.deepEqual(seen, [`http://127.0.0.1:${port}/a 1280 2 hi`]);
  assert.deepEqual(
    good.frames.map((f) => `${f.step} ${f.ok} ${f.note}`),
    ["click Go true clicked", "expect Done true shown"],
  );
  assert.equal(readFileSync(good.frames[1].path!, "utf8"), "PNG2");
  assert.match(good.frames[0].sha256!, /^[0-9a-f]{64}$/);
  const bad = await playStory({ file: join(dir, "good.yaml"), cwd: dir, config, folder, play: play(true) });
  assert.deepEqual([bad.ok, bad.frames[1].note], [false, '"Done" never showed']);
  const broken = await playStory({ file: join(dir, "bad.yml"), cwd: dir, config, folder, play: play(false) });
  assert.deepEqual([broken.ok, broken.error], [false, "a storyboard needs a list of steps"]);
  assert.equal(existsSync(join(folder, "story-good-1.png")), true);
});
