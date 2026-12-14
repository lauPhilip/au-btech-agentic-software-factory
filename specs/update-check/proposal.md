# Proposal: tell people when a Wizard update is out

Tracking issue: #739. Asked by Lau on 2026-12-14. Approved on 2026-12-14.

Proposal with a mock: https://claude.ai/artifact/LPNiKQqAYsR2wWtWFDTGDM

## Problem

Once Factory Wizard is installed, nothing tells you a newer version is out. People keep running old versions, with old bugs and old rules.

## Existing work to reuse

| Option | What it does | Fit |
| --- | --- | --- |
| Own small check | One call to GitHub's "latest release" API, compare versions, show a notice | Small, no new package, works unsigned and with our NSIS installer |
| electron-updater | Comes with electron-builder; downloads and installs in the background | Good later for #195; silent install of unsigned code is a hard sell to company IT |
| update-electron-app | Electron's free update service for public GitHub repos | Only Squirrel installers on Windows, and signed Mac apps; we use NSIS |

## Recommendation

Own small check, notify only. At start and once a day the installed Wizard asks GitHub for the latest release. If it is newer, an **Update x.y.z** button shows on the taskbar. It opens a small window with what changed, **Download** (opens the release page in the browser), **Later** and **Skip this version**. The Wizard never downloads or installs anything by itself.

## Decisions

- On by default, with a switch on the Settings page. `FACTORY_WIZARD_UPDATES=off` turns it off for a whole company.
- Shown on the taskbar and in About.
- Drafts and pre-releases are skipped. Offline, blocked or rate-limited checks say nothing.
- The switch and a skipped version are kept on this computer, in `updates.json` in the app's data folder.
- It runs in the installed app only. From a checkout you update with git. `FACTORY_WIZARD_UPDATE_URL` points it at another server, for feature tests.
- v0.1.0 becomes the first real release, with the setup .exe, in our branding.
- Auto-install (#195) stays parked until builds are signed (#193).

## Plan

1. #734: this proposal.
2. #735: `wizard/server/updates.ts`, version compare and daily check, with unit tests.
3. #736: taskbar button, pop-up, About line and Settings switch, with a feature test.
4. #737: branded installer.
5. #738: release workflow.
6. #328: publish v0.1.0.
