# Proposal: Windows installer for Factory Wizard

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

A company should install Factory Wizard like any Windows program: run a setup .exe and start it from the Start menu, with no terminal. Today it only runs with `npm run wizard -- --repo <path>`. Issue #61, part of #53.

Four gaps stop the app from working once installed:

- **Repo.** The repo comes from `--repo` and defaults to the current folder. From the Start menu that is the install folder.
- **Own files.** The window icon is read from `brand/logo/` in the repo, which is not inside an installed app.
- **Tools.** Agents start with `npx`, and git and `gh` make branches and draft PRs. Nothing tells the user when one is missing.
- **Checks.** The review step runs the factory checks with the repo's own `node_modules/tsx`, so the repo needs `npm ci` once.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| electron-builder | https://www.electron.build | NSIS installer, later MSI, signing and updates | MIT |
| Electron Forge | https://www.electronforge.io | Compared, not chosen | MIT |
| MSIX | https://learn.microsoft.com/en-us/windows/apps/dev-tools/winapp-cli/guides/electron-packaging | Compared, not chosen | n/a |
| SignPath Foundation | https://signpath.org | Free signing for open source, later | n/a |
| Azure Artifact Signing | https://azure.microsoft.com/en-us/products/artifact-signing | Paid signing, later | n/a |

## Options

1. **electron-builder, NSIS:** one YAML file, per-user install with no admin prompt, and the same tool can later make an MSI, sign and update. One more dev dependency.
2. **Electron Forge, Squirrel:** the official tool, but little control over install, and Squirrel installs are hard for IT to manage.
3. **MSIX only:** good for company IT, but it will not install unless signed, which blocks testing now.
4. **Do nothing:** users need Node, git and a terminal. Most company users will not get past that.

## Recommendation

Option 1. Build an unsigned per-user NSIS installer in CI on `windows-latest` and keep it as a CI download, not a release. Do not bundle Node, git or gh: companies already manage them, and a bundled Node is a second runtime to patch. Instead the Wizard checks for them on start and links to what is missing. On first start the Wizard asks for the repo folder and keeps a short recent list. `--repo` still works.

Signing, auto-update and an MSI wait for a release (#193, #195, #196). Unsigned builds show a SmartScreen warning until then.

## Zones and autonomy

Touches `wizard/`, `test/`, `.github/workflows/` and `docs/`. No new access beyond what those zones allow. The CI job builds and uploads a file; it publishes nothing.

## Open questions

- [x] electron-builder with a per-user NSIS installer: approved by Lau, 2026-12-10.
- [x] Bundle Node: no, check and link instead.
- [ ] Apply to SignPath Foundation before the first release?
