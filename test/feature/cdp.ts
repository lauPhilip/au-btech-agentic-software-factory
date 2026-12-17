// Drives the real Factory Wizard for feature tests: starts the built Electron app on a test repo (under Xvfb on Linux), connects over the
// Chrome DevTools Protocol, and lets a test click, press keys, wait for text, and read the page. Needs `npm run wizard:build` first; allows a minute for a cold first start on CI. xvfb-run starts at a random display number, since feature test files run 3 at once.
// On Windows the app's data folder goes under the test's XDG_CONFIG_HOME (FACTORY_WIZARD_DATA), as it does on Linux. close() waits until every process of the app has exited (up to 10 s), so a test can delete the app's home folder right after it. remove() tries again for up to 15 s while Windows still holds a file or folder of a killed process (EBUSY): rmSync's own maxRetries does not retry EBUSY on a folder inside the tree.
// VISIBLE (also used by wizard.ts) keeps a window covered by another test's window drawing on Windows.
// The window opens on the Workbench page (FACTORY_WIZARD_PAGE), not the Desktop. openPage opens another page from the Desktop.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";

function running(group: number): boolean {
  if (process.platform !== "linux") return false;
  for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").pop()!.split(" ");
      if (Number(fields[2]) === group && fields[0] !== "Z") return true;
    } catch {
      continue;
    }
  }
  return false;
}

export const VISIBLE = ["--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows"];
const LOCKED = new Set(["EBUSY", "EPERM", "ENOTEMPTY"]);

export function remove(...dirs: string[]): void {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const dir of dirs) {
    for (const end = Date.now() + 15_000; ; Atomics.wait(pause, 0, 0, 250)) {
      try {
        rmSync(dir, { recursive: true, force: true });
        break;
      } catch (err) {
        if (!LOCKED.has((err as NodeJS.ErrnoException).code ?? "") || Date.now() > end) throw err;
      }
    }
  }
}

function waitForExit(group: number): void {
  const until = Date.now() + 10_000;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  while (running(group) && Date.now() < until) Atomics.wait(pause, 0, 0, 100);
  if (process.platform !== "linux") Atomics.wait(pause, 0, 0, 1_000);
}

async function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
}

const ESCAPED: Record<string, string> = { "<": "\\u003C", ">": "\\u003E", "/": "\\u002F", "\u2028": "\\u2028", "\u2029": "\\u2029" };

function literal(value: string): string {
  return JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (c) => ESCAPED[c]);
}

export class Wizard {
  private id = 0;
  private readonly pending = new Map<number, (value: unknown) => void>();

  private constructor(
    private readonly child: ChildProcess,
    private readonly socket: WebSocket,
  ) {
    socket.onmessage = (m) => {
      const data = JSON.parse(String(m.data)) as { id?: number; result?: unknown };
      const done = typeof data.id === "number" ? this.pending.get(data.id) : undefined;
      if (typeof done === "function") done(data.result);
    };
  }

  static async open(repo: string, env: Record<string, string> = {}): Promise<Wizard> {
    const port = await freePort();
    const binary = createRequire(import.meta.url)("electron") as unknown as string;
    const electron = [binary, "--no-sandbox", ...VISIBLE, `--remote-debugging-port=${port}`, "dist/wizard/main.js", "--repo", repo];
    const [command, args] =
      process.platform === "linux" && !process.env.DISPLAY
        ? ["xvfb-run", ["-a", "-n", String(100 + Math.floor(Math.random() * 800)), ...electron]]
        : [electron[0], electron.slice(1)];
    const appData = process.platform === "win32" && env.XDG_CONFIG_HOME ? { FACTORY_WIZARD_DATA: `${env.XDG_CONFIG_HOME}\\Factory Wizard` } : {};
    const child = spawn(command, args, {
      env: { ...process.env, FACTORY_WIZARD_PAGE: "workbench", ...appData, ...env },
      stdio: "ignore",
      detached: process.platform !== "win32",
    });
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const pages = await fetch(`http://127.0.0.1:${port}/json`).then(
        (r) => r.json() as Promise<{ type: string; webSocketDebuggerUrl: string }[]>,
        () => [],
      );
      const page = pages.find((p) => p.type === "page");
      if (!page) continue;
      const socket = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((r) => (socket.onopen = r));
      return new Wizard(child, socket);
    }
    if (process.platform === "win32" || child.exitCode !== null) child.kill();
    else process.kill(-child.pid!);
    throw new Error("the Wizard did not open");
  }

  private call(method: string, params: object = {}): Promise<unknown> {
    const id = ++this.id;
    return new Promise((done) => {
      this.pending.set(id, done);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T>(expression: string): Promise<T> {
    const answer = (await this.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as { result?: { value?: T } };
    return answer.result?.value as T;
  }

  text(): Promise<string> {
    return this.eval<string>("document.body.innerText");
  }

  async waitFor(pattern: RegExp, ms = 30_000): Promise<string> {
    const until = Date.now() + ms;
    for (;;) {
      const text = await this.text();
      if (pattern.test(text)) return text;
      if (Date.now() > until) throw new Error(`timed out waiting for ${pattern}; page says:\n${text.slice(0, 2000)}`);
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  click(label: string): Promise<boolean> {
    return this.eval<boolean>(
      `(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${literal(label)}); b?.click(); return !!b; })()`,
    );
  }

  async openPage(name: string): Promise<boolean> {
    return (await this.click("Desktop")) && this.click(name);
  }

  clickLast(label: string): Promise<boolean> {
    return this.eval<boolean>(
      `(() => { const b = [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === ${literal(label)}).at(-1); b?.click(); return !!b; })()`,
    );
  }

  choose(selector: string, value: string): Promise<boolean> {
    return this.eval<boolean>(
      `(() => { const s = document.querySelector(${literal(selector)}); if (!s) return false; s.value = ${literal(value)}; s.dispatchEvent(new Event("change")); return true; })()`,
    );
  }

  async tellLead(text: string): Promise<void> {
    const ready = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Send" && !b.disabled)`;
    if (!(await this.eval<boolean>(ready))) await this.click("Start lead for factory");
    for (let i = 0; i < 80 && !(await this.eval<boolean>(ready)); i++) await new Promise((r) => setTimeout(r, 250));
    await this.eval(
      `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = ${literal(text)}; t.dispatchEvent(new Event("input")); })()`,
    );
    await this.click("Send");
  }

  async startThread(task: string): Promise<void> {
    await this.tellLead(`start thread: ${task}`);
    await this.waitFor(new RegExp(`Start a thread\\? ${task}`));
    await this.click("Start");
    await this.waitFor(/Thread: started\./);
  }

  async key(key: string, code: string, keyCode: number, modifiers = 0): Promise<void> {
    for (const type of ["rawKeyDown", "keyUp"])
      await this.call("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers });
  }

  close(): void {
    this.socket.close();
    if (process.platform === "win32") {
      try {
        execFileSync("taskkill", ["/pid", String(this.child.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        this.child.kill();
      }
      waitForExit(this.child.pid!);
      return;
    }
    try {
      process.kill(-this.child.pid!);
    } catch {
      this.child.kill();
    }
    waitForExit(this.child.pid!);
    try {
      process.kill(-this.child.pid!, "SIGKILL");
    } catch {
      return;
    }
  }
}
