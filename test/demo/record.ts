// Records the demo GIF in docs/images/wizard-demo.gif, and a Microsoft Store trailer of the same run (1920x1080 MP4 and PNG thumbnail) in .factory/demo/.
// Usage: npm run demo:gif. Linux only: it needs Xvfb and ffmpeg, and it runs npm run wizard:build first. It opens the real Wizard on a temp repo
// with an "invoices" project, on its own Xvfb display, with a clean env (no agent keys), a stub gh that says signed in, and the scripted agent in
// test/demo/demo-agent.mjs. A pixel cursor drawn in the page shows each click. Rerun it after a UI change that the GIF shows.
import { _electron, type Locator } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { makeRepo } from "../feature/wizard.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const AGENT = join(ROOT, "test/demo/demo-agent.mjs");
const GIF = join(ROOT, "docs/images/wizard-demo.gif");
const OUT = join(ROOT, ".factory/demo");
const W = 1280;
const H = 800;
const CURSOR = '<svg width="22" height="22" viewBox="0 0 11 11" shape-rendering="crispEdges"><path d="M0 0h1v1h1v1h1v1h1v1h1v1h1v1h1v1h-3v1h1v1h1v1h-2v-1h-1v-1h-1v1h-1v1h-1z" fill="#1B2A1E"/><path d="M1 2h1v1h1v1h1v1h1v1h1v1h-2v1h1v1h1v1h-1v-1h-1v-1h-1v1h-1z" fill="#fff"/></svg>';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const node = (code: string) => JSON.stringify(`"${process.execPath}" -e "${code}"`);
const yaml = `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(AGENT)}] }\nevent_log: local\nchecks:\n  - { name: lint, run: ${node("")} }\n  - { name: tests, run: ${node("")} }\n`;
const project = "version: 1\nname: invoices\ndescription: The invoice app.\nrepos:\n  - github: acme/invoices\n    main: true\nthreads:\n  approval: ask\n  workspace: local\n";

execFileSync("npm", ["run", "wizard:build"], { cwd: ROOT, stdio: "inherit" });
mkdirSync(OUT, { recursive: true });
const repo = makeRepo({
  files: {
    "factory/wizard.yaml": yaml,
    "factory/projects/invoices/project.yaml": project,
    "factory/projects/invoices/context.md": "Invoice app, 12 years old.\n",
    "README.md": "# Invoices\n",
    "src/invoice/format.ts": "export const invoiceDate = (d: Date) => d.toISOString().slice(0, 10);\n",
  },
});
rmSync(join(repo, "factory/projects/demo"), { recursive: true });
execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "invoices"]);
const home = mkdtempSync(join(tmpdir(), "demo-home-"));
mkdirSync(join(home, "data"), { recursive: true });
mkdirSync(join(home, "bin"));
writeFileSync(join(home, "bin/gh"), '#!/bin/sh\nif [ "$1" = auth ]; then echo "  Logged in to github.com account acme-dev"; exit 0; fi\nexit 1\n');
chmodSync(join(home, "bin/gh"), 0o755);

let n = 90;
while (existsSync(`/tmp/.X11-unix/X${n}`)) n++;
const display = `:${n}`;
const xvfb = spawn("Xvfb", [display, "-screen", "0", `${W}x${H}x24`, "-nolisten", "tcp"], { stdio: "ignore" });
while (!existsSync(`/tmp/.X11-unix/X${n}`)) await wait(50);
const env = { PATH: `${join(home, "bin")}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: home, DISPLAY: display, LANG: "en_US.UTF-8", ELECTRON_DISABLE_SECURITY_WARNINGS: "1", FACTORY_WIZARD_DATA: join(home, "data") };
const raw = join(OUT, "raw.mp4");
const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-framerate", "15", "-video_size", `${W}x${H}`, "-i", display, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", raw], { stdio: ["pipe", "inherit", "inherit"] });
const app = await _electron.launch({ args: [join(ROOT, "dist/wizard/main.js"), "--no-sandbox", "--repo", repo], cwd: ROOT, env, timeout: 60_000 });
const page = await app.firstWindow();
await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: w, height: h }), [W, H]);
await page.waitForSelector("wizard-app");
await page.addStyleTag({ content: "#demo-cursor{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transition:transform .5s steps(10)}" });
await page.evaluate((svg) => {
  const c = document.createElement("div");
  c.id = "demo-cursor";
  c.innerHTML = svg;
  c.style.transform = "translate(640px,400px)";
  document.body.append(c);
}, CURSOR);

const click = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  await page.evaluate(([x, y]) => (document.getElementById("demo-cursor")!.style.transform = `translate(${x}px,${y}px)`), [b.x + b.width / 2, b.y + b.height / 2]);
  await wait(650);
  await l.click();
};

let failed: unknown;
try {
  await wait(3500);
  await click(page.getByRole("group", { name: "Pages" }).getByRole("button", { name: "Workbench", exact: true }));
  await wait(800);
  const lead = page.locator("wizard-lead");
  const start = lead.getByRole("button", { name: /Start lead for/ });
  if (await start.isVisible()) await click(start);
  await wait(800);
  const box = lead.getByRole("textbox", { name: "Message the lead" });
  await click(box);
  await box.pressSequentially("Invoices show dates as 2026-11-20. Danish customers want 20.11.2026.", { delay: 45 });
  await wait(500);
  await click(lead.getByRole("button", { name: "Send", exact: true }));
  const card = page.locator(".card", { hasText: "Start a thread?" });
  await card.waitFor({ timeout: 20_000 });
  await wait(1500);
  await click(card.getByRole("button", { name: "Start", exact: true }));
  const threads = page.getByRole("list", { name: "Threads" }).getByRole("button").first();
  await threads.waitFor();
  await wait(600);
  await click(threads);
  const pane = page.getByRole("region", { name: "Thread" });
  const allow = pane.getByRole("button", { name: "Allow", exact: true });
  await allow.waitFor({ timeout: 30_000 });
  await wait(1800);
  await click(allow);
  await pane.getByText(/Done\. Invoice dates/).waitFor({ timeout: 20_000 });
  await wait(1800);
  await click(pane.getByRole("tab", { name: "Diff and checks" }));
  await wait(1000);
  await click(pane.getByRole("button", { name: "Run all checks" }));
  const checks = pane.getByRole("list", { name: "Checks" });
  await checks.getByText(/^At commit [0-9a-f]{7}$/).waitFor({ timeout: 30_000 });
  await wait(1200);
  await click(pane.getByRole("button", { name: "Verify", exact: true }));
  await checks.getByText(/^Verdict: verified at/).waitFor({ timeout: 40_000 });
  await wait(2500);
} catch (e) {
  failed = e;
  await page.screenshot({ path: join(OUT, "error.png") });
}
ff.stdin.write("q");
await new Promise((r) => ff.on("exit", r));
await app.close().catch(() => undefined);
xvfb.kill();
for (const dir of [repo, home]) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
if (failed) throw failed;

const palette = "fps=10,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-vf", palette, GIF]);
const store = "scale=1728:1080:flags=lanczos,pad=1920:1080:96:0:0x4E6E45,fps=30,format=yuv420p";
const mp4 = ["-c:v", "libx264", "-profile:v", "high", "-bf", "2", "-g", "15", "-crf", "18", "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "384k", "-shortest", "-movflags", "+faststart"];
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-vf", store, ...mp4, join(OUT, "wizard-demo.mp4")]);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-sseof", "-1", "-i", raw, "-vf", store, "-frames:v", "1", join(OUT, "wizard-demo-thumb.png")]);
console.log(`Wrote ${GIF}, and the Store trailer (1920x1080 MP4 + thumbnail) in ${OUT}`);
