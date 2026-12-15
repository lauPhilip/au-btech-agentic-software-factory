// Tests for the Windows installer config (electron-builder.yml): per-user install with no admin prompt, the Twin stacks icon, the two branded
// steps (Welcome, Finish) with art from src/brand/art.ts in the right sizes and formats, the release notes and the Release workflow,
// the Microsoft Store package and its tiles, the entry point the Wizard build writes, the Linux .deb and AppImage with the 1024 px icon and the CI job that installs the .deb, the ad-hoc signed Apple silicon .dmg and its CI job, and only the built app in the package, with its packages bundled into the scripts so no node_modules ship. A new file because test/wizard.test.ts and test/checks.test.ts are near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TILES, writeArt } from "../src/brand/art.ts";
import { Canvas, readLogo, textWidth } from "../src/brand/pixels.ts";
import { changelogSection, releaseNotes } from "../src/release/notes.ts";
import { parse } from "yaml";

interface BuilderConfig {
  appId: string;
  productName: string;
  extraMetadata: { name: string; main: string };
  files: string[];
  directories: { buildResources: string };
  win: { target: { target: string }[]; icon: string };
  mac: { target: { target: string; arch: string[] }[]; icon: string; identity: string; notarize: boolean; extraResources: { from: string }[] };
  linux: { target: { target: string; arch: string[] }[]; icon: string; extraResources: { from: string }[]; artifactName: string };
  appx: { identityName: string; displayName: string; publisher: string; publisherDisplayName: string; artifactName: string };
  electronFuses: Record<string, boolean>;
  nsis: {
    oneClick: boolean;
    perMachine: boolean;
    allowElevation: boolean;
    createStartMenuShortcut: boolean;
    include: string;
    installerSidebar: string;
    installerHeader: string;
  };
}

const config = parse(readFileSync("electron-builder.yml", "utf8")) as BuilderConfig;
const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;

test("the installer is a per-user NSIS setup with a Start menu shortcut and no admin prompt", () => {
  assert.deepEqual([config.productName, config.extraMetadata.name], ["Factory Wizard", "factory-wizard"]);
  assert.deepEqual(
    config.win.target.map((t) => t.target),
    ["nsis", "appx"],
  );
  assert.deepEqual([config.nsis.perMachine, config.nsis.allowElevation, config.nsis.createStartMenuShortcut], [false, false, true]);
  assert.ok(existsSync(config.win.icon), config.win.icon);
  assert.match(scripts["wizard:dist"], /electron-builder --publish never/);
});

test("the Store package has the Partner Center identity and takes its tiles from the brand art", () => {
  assert.deepEqual([config.appx.identityName, config.appx.displayName], ["factory-wizard.FactoryWizard", "Factory Wizard"]);
  assert.deepEqual([config.appx.publisher, config.appx.publisherDisplayName], ["CN=ED3DD3E1-DA0C-4539-A55E-A427926C2D83", "factory-wizard"]);
  assert.match(config.appx.artifactName, /^Factory-Wizard-Store-/);
  assert.equal(config.directories.buildResources, "dist/brand");
  const files = writeArt(mkdtempSync(join(tmpdir(), "tiles-")));
  for (const [name, w, h] of TILES) {
    const png = readFileSync(files.find((f) => f.endsWith(join("appx", name)))!);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [w, h], name);
  }
});

test("Linux gets an x64 .deb and AppImage with ripgrep and the 1024 px icon, and CI installs the .deb and tests it", () => {
  assert.deepEqual(
    config.linux.target.map((t) => [t.target, t.arch.join()]),
    [
      ["deb", "x64"],
      ["AppImage", "x64"],
    ],
  );
  assert.match(config.linux.extraResources[0].from, /ripgrep-linux-x64\/bin$/);
  assert.match(config.linux.artifactName, /^Factory-Wizard-\$\{version\}-linux-/);
  const files = writeArt(mkdtempSync(join(tmpdir(), "icon-")));
  const icon = readFileSync(files.find((f) => f.endsWith("icon.png"))!);
  assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], [1024, 1024]);
  assert.equal(config.linux.icon, `${config.directories.buildResources}/icon.png`);
  const flow = parse(readFileSync(".github/workflows/installer.yml", "utf8")) as { jobs: Record<string, { "runs-on": string; steps: { run?: string }[] }> };
  const steps = flow.jobs.linux.steps.map((s) => s.run ?? "").join("\n");
  assert.equal(flow.jobs.linux["runs-on"], "ubuntu-latest");
  for (const part of ["apt-get install", "WIZARD_EXE", "app.feature.test.ts", "apt-get remove"]) assert.ok(steps.includes(part), part);
});

test("Mac gets an ad-hoc signed Apple silicon .dmg with ripgrep and the same icon, and CI copies the app out and tests it", () => {
  assert.deepEqual(
    config.mac.target.map((t) => [t.target, t.arch.join()]),
    [["dmg", "arm64"]],
  );
  assert.deepEqual([config.mac.identity, config.mac.notarize, config.mac.icon], ["-", false, config.linux.icon]);
  assert.match(config.mac.extraResources[0].from, /ripgrep-darwin-arm64\/bin$/);
  const flow = parse(readFileSync(".github/workflows/installer.yml", "utf8")) as {
    jobs: Record<string, { "runs-on": string; steps: { run?: string; env?: Record<string, string> }[] }>;
  };
  assert.ok(
    flow.jobs.mac.steps.some((s) => s.run === "npm run wizard:dist" && s.env?.CSC_FOR_PULL_REQUEST === "true"),
    "ad-hoc signed on pull requests too",
  );
  const steps = flow.jobs.mac.steps.map((s) => s.run ?? "").join("\n");
  assert.equal(flow.jobs.mac["runs-on"], "macos-latest");
  for (const part of ["hdiutil attach", "codesign --verify", "WIZARD_EXE", "app.feature.test.ts", "rm -rf"]) assert.ok(steps.includes(part), part);
});

test("the package starts the built main bundle and holds only the built app, with its packages bundled and no node_modules", () => {
  assert.ok(scripts["wizard:build"].includes(`--outfile=${config.extraMetadata.main}`));
  const included = config.files.filter((f) => !f.startsWith("!"));
  assert.ok(
    included.every((f) => f === "package.json" || f.startsWith("dist/wizard")),
    included.join(", "),
  );
  assert.ok(config.files.includes("!node_modules/**"));
  for (const out of ["main.js", "mcp.js", "factory.js"]) {
    const build = scripts["wizard:build"].split(" && ").find((step) => step.includes(`--outfile=dist/wizard/${out}`)) ?? "";
    assert.ok(!build.includes("--packages=external") && build.includes("createRequire"), `${out} bundles its packages`);
  }
});

test("the installer has two branded steps and always installs for this user only", () => {
  assert.equal(config.nsis.oneClick, false);
  const pages = readFileSync(config.nsis.include, "utf8");
  assert.match(pages, /!macro customInstallMode\s+StrCpy \$isForceCurrentInstall "1"/);
  assert.match(pages, /MUI_PAGE_WELCOME/);
  assert.match(scripts["wizard:dist"], /npm run brand:art && electron-builder/);
  assert.ok(scripts["brand:art"].endsWith("dist/brand"));
});

test("the art is made from the logo and tokens in the sizes NSIS and the release page need", () => {
  const files = writeArt(mkdtempSync(join(tmpdir(), "art-")));
  const size = (name: string) => readFileSync(files.find((f) => f.endsWith(name))!);
  const bmp = (name: string) => [size(name).toString("ascii", 0, 2), size(name).readInt32LE(18), size(name).readInt32LE(22), size(name).readUInt16LE(28)];
  assert.deepEqual(bmp("installer-sidebar.bmp"), ["BM", 164, 314, 24]);
  assert.deepEqual(bmp("installer-header.bmp"), ["BM", 150, 57, 24]);
  const png = size("banner.png");
  assert.deepEqual([png.subarray(1, 4).toString("ascii"), png.readUInt32BE(16), png.readUInt32BE(20)], ["PNG", 1280, 320]);
  assert.ok(config.nsis.installerSidebar.endsWith("installer-sidebar.bmp") && config.nsis.installerHeader.endsWith("installer-header.bmp"));
  const logo = readLogo(readFileSync("brand/logo/twin-stacks.svg", "utf8"));
  assert.equal(logo.length, 18);
  assert.ok(logo.flat().filter(Boolean).length > 100);
  assert.equal(textWidth("AB", 2), 22);
  const canvas = new Canvas(6, 7, [0, 0, 0]);
  canvas.text("I", 0, 0, 1, [255, 255, 255]);
  assert.deepEqual([...canvas.pixels.subarray(3, 6)], [255, 255, 255]);
});

test("release notes take the version's changelog section, so its list lines come first for the update notice", () => {
  const changelog = "# Changelog\n\n## 0.2.0\n\n- Faster start\n- Fewer clicks\n\n## 0.1.0\n\n- First\n";
  assert.equal(changelogSection(changelog, "0.2.0"), "- Faster start\n- Fewer clicks");
  assert.equal(changelogSection(changelog, "0.2"), undefined);
  const notes = releaseNotes(changelog, "0.2.0", "o/r");
  assert.ok(notes.startsWith("![Factory Wizard 0.2.0](https://github.com/o/r/releases/download/v0.2.0/banner.png)"));
  assert.deepEqual(
    notes
      .split("\n")
      .filter((l) => l.startsWith("- "))
      .slice(0, 2),
    ["- Faster start", "- Fewer clicks"],
  );
  assert.equal(notes.split("\n").filter((l) => l.startsWith("- ")).length, 2, "install lines are not list lines, so the update notice shows only what changed");
  for (const file of [
    "Factory-Wizard-Setup-0.2.0.exe",
    "Factory-Wizard-0.2.0-mac-arm64.dmg",
    "Factory-Wizard-0.2.0-linux-amd64.deb",
    "Open Anyway",
    "shasum -a 256",
  ])
    assert.ok(notes.includes(file), file);
  assert.throws(() => releaseNotes(changelog, "0.3.0", "o/r"), /no "## 0.3.0" section/);
  assert.throws(() => releaseNotes(changelog, "0.2.0|x", "o/r"), /not a version/);
  assert.ok(changelogSection(readFileSync("CHANGELOG.md", "utf8"), (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version));
});

test("the Release workflow is started by hand, reuses the installer build and test, and publishes the Windows, Mac and Linux files, checksums and banner", () => {
  const flow = parse(readFileSync(".github/workflows/release.yml", "utf8")) as {
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    jobs: Record<string, { uses?: string; needs?: string; permissions?: Record<string, string>; steps?: { run?: string }[] }>;
  };
  assert.deepEqual(Object.keys(flow.on), ["workflow_dispatch"]);
  assert.equal(flow.permissions.contents, "read");
  assert.equal(flow.jobs.installer.uses, "./.github/workflows/installer.yml");
  assert.deepEqual([flow.jobs.publish.needs, flow.jobs.publish.permissions?.contents], ["installer", "write"]);
  const publish = flow.jobs.publish.steps?.map((s) => s.run ?? "").join("\n") ?? "";
  for (const part of [
    "gh release create",
    "Factory-Wizard-Setup-$VERSION.exe",
    "-mac-arm64.dmg",
    "-linux-amd64.deb",
    "-linux-x86_64.AppImage",
    "-eq 4",
    "SHA256SUMS.txt",
    "banner.png",
    "src/release/notes.ts",
  ])
    assert.ok(publish.includes(part), part);
  const installer = parse(readFileSync(".github/workflows/installer.yml", "utf8")) as { on: Record<string, unknown> };
  assert.ok("workflow_call" in installer.on);
});

test("Electron fuses lock the packaged app, but keep run-as-node for the tool server and CLI, and --inspect for the packaged app test", () => {
  assert.deepEqual(config.electronFuses, {
    runAsNode: true,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: true,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
  });
  assert.match(readFileSync("wizard/main.ts", "utf8"), /ELECTRON_RUN_AS_NODE/);
});
