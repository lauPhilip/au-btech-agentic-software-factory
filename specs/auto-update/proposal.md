# Proposal: the Wizard installs its own updates

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** approved (Lau asked for it on 2026-12-16 and to go ahead overnight with the recommended answers)

## Problem

Today the Wizard only says a new version is out (specs/update-check). Download opens the release page, and people must find the right file, run it and click through the setup. Many will stay on an old version. Issue #195 parked auto-update until there was a release; v0.1.0 is out and v0.2.0 is next.

## Fit with intent

Verdict: fits. Companies want a tool that keeps itself current without IT work. Says no to paid signing and to updates nobody agreed to. Cheapest test: install 0.1.x, release a newer version, click Update now and see the new version start.

## Kill criteria

If more than 1 in 5 update attempts fail in the installer CI test or in reports by 2027-03-01, go back to notify-only.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| electron-updater | https://www.electron.build/auto-update | Download, sha512 check, silent NSIS install, AppImage and .deb install, restart | MIT |
| electron-builder `latest.yml` | https://www.electron.build/configuration/publish | Update files (version, file, sha512) next to each release | MIT |
| Our update check | wizard/server/updates.ts | Finding the new version, the off switch, Skip, the Store rule | Apache-2.0 |
| VS Code "Restart to update" | https://code.visualstudio.com/docs/supporting/faq#_how-do-i-opt-out-of-vs-code-autoupdates | Download in the background, restart when the person says so | MIT |

## Domain examples

none

## How it works (recommended)

1. The update check finds a newer version, as today.
2. The update window gets **Update now** next to Download. The Wizard downloads the new setup file in the background and shows progress on the taskbar button.
3. electron-updater checks the file against the sha512 in the release's `latest.yml` before it runs anything.
4. When it is ready the button says **Restart to update**. If agents are working, the Wizard asks first. If the person quits instead, it installs on quit.
5. The new version starts by itself.

Nothing downloads or installs without a click. The off switch, Skip and the Store rule stay as they are.

The Wizard tells electron-updater where the files are (the release's download folder, from our own check), so there is one check, not two. Tests point it at a local server, as they do for the check now.

## Per platform

| Platform | Install file | Auto-update | Why |
| --- | --- | --- | --- |
| Windows | per-user NSIS .exe | yes, silent, no admin prompt | Unsigned is fine: electron-updater only checks the signature when the app names a publisher, and the sha512 still checks the file. |
| Linux AppImage | .AppImage | yes, swaps the file | Supported by electron-updater. |
| Linux .deb | .deb | yes, asks for the admin password (pkexec) | Installing a package needs root. |
| Mac | .dmg (ad-hoc signed) | no, Download stays | Mac updates (Squirrel.Mac) need an Apple Developer ID signature ($99 a year). Turns on if someone pays later. |
| Microsoft Store | .appx | no | The Store updates it. |

## Options

1. **electron-updater, driven by our check (recommended):** reuses a well-used library, safe file checks, works on Windows and Linux. Adds one package. Releases must carry `latest.yml` and `latest-linux.yml`.
2. **Our own download and run:** fetch the .exe, check it against SHA256SUMS.txt, run it with /S. No new package, but we would rewrite what electron-updater already does, and Linux would need more work.
3. **Do nothing:** people keep old versions; the notice stays.

## Recommendation

Option 1. It is the standard Electron way, free, and needs no signing on Windows or Linux. Mac keeps the Download button until the app is signed.

## Plan

One issue and one pull request each:

1. This proposal (#1124).
2. Release files (#1125): `publish` in electron-builder.yml so builds make `latest.yml` and `latest-linux.yml`; the installer and release workflows keep and publish them.
3. Server (#1126): `wizard/server/install.ts` wraps electron-updater (download, progress, install on quit, restart), with unit tests.
4. UI (#1127): Update now, progress and Restart to update in the update window and on the taskbar, with a feature test against a local server.
5. Real update test (#1128) in the Windows installer job: install, update to a test build, check the new version starts.
6. Docs (#1129): docs/install.md and the changelog.

## Zones and autonomy

wizard/ and .github/workflows/ (auto mode for the Wizard, workflows reviewed). No extra access needed.

## Open questions

- [x] Ask before installing, or install by itself? Ask (Update now). A later "install updates for me" switch can come if people want it.
- [x] Mac? Notify-only until the app is signed.
