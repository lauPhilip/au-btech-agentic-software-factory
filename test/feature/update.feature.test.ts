// Feature test for a real update of the installed Wizard on Windows (installer.yml). The job installs the setup .exe, then builds the same app
// as version 9.9.9 into UPDATE_DIR. This test serves that build like a GitHub release, opens the installed app (WIZARD_EXE), clicks Update now
// and Restart to update, and waits until the installed factory-wizard.exe is 9.9.9 (Windows writes 9.9.9.0): the download, the sha512 check, the silent install and the
// restart all ran for real. Skipped anywhere else, since it needs both builds.
import { test } from "node:test";
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { execFileSync, spawnSync } from "node:child_process";
import { basename, join } from "node:path";
import type { AddressInfo } from "node:net";
import assert from "node:assert/strict";
import { openWizard } from "./wizard.ts";

const exe = process.env.WIZARD_EXE;
const dir = process.env.UPDATE_DIR;

function version(file: string): string {
  return execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item -LiteralPath '${file}').VersionInfo.ProductVersion`], { encoding: "utf8" }).trim();
}

test("the installed Wizard updates itself to a newer release and starts again", { skip: process.platform !== "win32" || !exe || !dir }, async () => {
  const release = { tag_name: "v9.9.9", html_url: "https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/tag/v9.9.9", body: "- Update test" };
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    const path = (req.url ?? "").split("?")[0];
    if (path === "/latest") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(release));
    const file = join(dir!, basename(path));
    if (path.startsWith("/download/v9.9.9/") && existsSync(file)) return void createReadStream(file).pipe(res.writeHead(200));
    res.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  assert.ok(!version(exe!).startsWith("9.9.9"));
  const wizard = await openWizard({
    env: { FACTORY_WIZARD_UPDATES: "", FACTORY_WIZARD_UPDATE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest` },
  });
  try {
    const { page } = wizard;
    await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Update 9.9.9" }).click();
    const box = page.getByRole("dialog", { name: "Factory Wizard 9.9.9 is out" });
    await box.getByRole("button", { name: "Update now" }).click();
    await box.getByRole("button", { name: "Restart to update" }).click({ timeout: 180_000 });
    let now = "";
    for (const end = Date.now() + 180_000; Date.now() < end && !now.startsWith("9.9.9"); await new Promise((r) => setTimeout(r, 2000))) {
      try {
        now = version(exe!);
      } catch {
        now = "";
      }
    }
    assert.match(now, /^9\.9\.9(\.0)?$/, asked.join(", "));
  } finally {
    server.close();
    await wizard.close().catch(() => {});
    spawnSync("taskkill", ["/IM", "factory-wizard.exe", "/T", "/F"]);
  }
});
