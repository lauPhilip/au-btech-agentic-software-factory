// Release notes for a GitHub release: the pixel banner on top, the version's section of CHANGELOG.md as "What's new" (its list lines come
// first, since the Wizard's update notice shows the first five), then how to install and check the download.
// The release workflow (.github/workflows/release.yml) runs it: npx tsx src/release/notes.ts <version> <owner/repo> > notes.md
// It fails when CHANGELOG.md has no "## <version>" section, so a release never goes out without notes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function changelogSection(changelog: string, version: string): string | undefined {
  const lines = changelog.split(/\r?\n/);
  const head = `## ${version}`;
  const start = lines.findIndex((line) => line === head || line.startsWith(`${head} `));
  if (start < 0) return undefined;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
}

export function releaseNotes(changelog: string, version: string, repo: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not a version like 0.1.0`);
  const section = changelogSection(changelog, version);
  if (!section) throw new Error(`CHANGELOG.md has no "## ${version}" section`);
  const download = `https://github.com/${repo}/releases/download/v${version}`;
  return [
    `![Factory Wizard ${version}](${download}/banner.png)`,
    "",
    "## What's new",
    "",
    section,
    "",
    "## Install",
    "",
    `Download **Factory-Wizard-Setup-${version}.exe** below and run it. It installs for you only, with no admin rights.`,
    "The file is not signed yet, so Windows says \"Windows protected your PC\". Click **More info**, then **Run anyway**.",
    `Full guide: [docs/install.md](https://github.com/${repo}/blob/v${version}/docs/install.md).`,
    "",
    "To check the download, compare its SHA-256 with **SHA256SUMS.txt**: `Get-FileHash .\\Factory-Wizard-Setup-" + version + ".exe` in PowerShell.",
    "",
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [version, repo] = process.argv.slice(2);
  process.stdout.write(releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version, repo));
}
