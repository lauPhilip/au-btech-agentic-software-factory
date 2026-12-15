# Proposal: Mac and Linux installers for Factory Wizard

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved (Lau asked for it on 2026-12-15 and to go ahead overnight with the recommended answers)

## Problem

Factory Wizard only installs on Windows. People on a Mac or on Linux have to clone the repo and run `npm run wizard`. Issue #937.

## Fit with intent

Verdict: fits. Companies must be able to install the Wizard without a terminal on the computers their developers use. Says no to paid signing for now. Cheapest test: install the .dmg on one Mac and the .deb on one Ubuntu PC.

## Kill criteria

If nobody downloads the Mac or Linux files from the first two releases after they ship, or by 2027-06-01, stop building them in CI.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| electron-builder | https://www.electron.build | dmg, deb and AppImage targets, as for the Windows setup | MIT |
| VS Code shell environment | https://github.com/microsoft/vscode/blob/main/src/vs/platform/shell/node/shellEnv.ts | Read PATH from the login shell when started from the Dock | MIT |
| fix-path / shell-path | https://github.com/sindresorhus/fix-path | Same idea, as a package; too small to add a dependency for | MIT |
| AppImage sandbox notes | https://docs.appimage.org/user-guide/troubleshooting/electron-sandboxing.html | Why the .deb is the pick on Ubuntu 24.04 | n/a |
| Homebrew 5.0.0 | https://brew.sh/2025/11/12/homebrew-5.0.0 | Casks that fail Gatekeeper are going away, so no cask yet | n/a |

## Domain examples

none

## Options

**Mac**

1. **Unsigned .dmg (ad-hoc signed by electron-builder), Apple silicon:** free. macOS says "Not Opened" the first time; people use System Settings > Privacy & Security > Open Anyway once.
2. **Developer ID and notarization:** no warning, but $99 a year. Later, if someone pays.
3. **Homebrew cask:** Homebrew drops casks that fail Gatekeeper, so not until we notarize.

**Linux**

1. **.deb and AppImage, x64:** free. The .deb sets up Chromium's sandbox, so it is the pick on Ubuntu and Debian. The AppImage runs on other distros; Ubuntu 24.04 blocks its sandbox.
2. **Flatpak (Flathub):** its sandbox hides the host's node, git and gh, which agents need.
3. **Snap:** needs "classic" confinement approval for the same reason.

**Do nothing:** Mac and Linux users keep running the Wizard from a clone.

## Recommendation

Mac option 1 and Linux option 1, built in the Installer workflow and published by the Release workflow. Each file is installed and feature-tested on a free GitHub runner, as the Windows setup is today.

App changes they need:

- **PATH.** An app started from the Dock or a menu does not get the shell's PATH, so node, npx, git and gh from Homebrew or nvm look missing. The installed app reads PATH from the login shell once at start, with a time limit.
- **Icon.** Mac needs a 512 px or larger icon. `npm run brand:art` draws a 1024 px one from the Twin stacks pixels.
- **ripgrep.** Ship the Mac and Linux `rg` next to the app, as on Windows.
- **Release.** Add the new files to the release and to `SHA256SUMS.txt`. The update notice already links to the release page, so it works on all three.

Parked: Intel Macs, Linux on ARM, notarization and a Homebrew cask, Flathub, Snap, auto-update (#195).

## Zones and autonomy

`specs/` and `docs/` (manual), `wizard/` and `src/` (auto), `electron-builder.yml`, `package.json` and `.github/` (manual, CODEOWNER approval).

## Open questions

- [x] Apple silicon only to start? Yes; Intel is a second runner when someone asks.
- [x] Pay for notarization? No, no budget.
