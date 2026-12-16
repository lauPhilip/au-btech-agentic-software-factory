# Proposal: keep jobs running when the Wizard is closed

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** approved (Lau's overnight OK, 2026-12-16)

Tracking issue: #1119.

## Problem

Tool jobs, issue triggers, the night shift and the merge watch only run while the Wizard window is open. Close the window and the app quits, so a stock check every hour or a "pick up new issues" trigger silently stops. People leave the window open all night just to keep jobs alive.

## Fit with intent

Fits the bet "Local-first factory": checks and jobs run inside Factory Wizard on the company's own PC, not in paid cloud CI. It says no to a hosted runner. Cheapest test: close the window on a repo with one tool job and see the next run in the log.

## Kill criteria

If by 2027-03-01 no adopter keeps it on (the setting stays off on every install we hear about), remove the tray and keep close = quit.

## Existing work to reuse

| Project, standard or pattern | Link | What we reuse | Licence |
| --- | --- | --- | --- |
| Electron `Tray` | https://www.electronjs.org/docs/latest/api/tray | Tray icon and menu on Windows, Mac and Linux | MIT |
| Electron `app.setLoginItemSettings` | https://www.electronjs.org/docs/latest/api/app | Start at login on Windows (per-user Run key, no admin) and Mac | MIT |
| Electron `app.requestSingleInstanceLock` | https://www.electronjs.org/docs/latest/api/app | One Wizard per data folder, so jobs never run twice | MIT |
| XDG autostart | https://specifications.freedesktop.org/autostart-spec/latest/ | A `.desktop` file in `~/.config/autostart` on Linux | n/a |
| The pattern itself | Docker Desktop, Slack, Teams | Close to tray, Quit from the tray menu | n/a |

## Domain examples

None.

## Options

1. **Tray mode in the Wizard (recommended).** Closing the window hides it; the Wizard keeps running with a tray icon. Everything that ticks today keeps ticking: tool jobs, issue triggers, night shift, merge watch. Optional start at login. Small: one new file for settings, one for the tray, a few lines in `main.ts`. Risk: people forget it runs, so the first close says so once, and the tray menu has Quit.
2. **Separate headless runner.** A `factory jobs run` CLI started by Windows Task Scheduler. Survives logout, but only tool jobs work (triggers and the night shift need agents and the Wizard's sessions), and it duplicates the job wiring. Task Scheduler setup is a support burden. Good later for a company-hosted runner.
3. **Windows service.** Needs admin rights to install; not possible on many company PCs. No.
4. **Do nothing.** Keep "leave the window open" in the docs.

## Recommendation

Option 1.

- **Keep running.** Settings switch "When I close the window": keep jobs running (default) or quit. It only keeps running when the repo has a job or trigger turned on; with nothing to run, close quits as today.
- **Tray.** Icon with the Twin stacks logo, tooltip "Factory Wizard: jobs keep running". Menu: Open Factory Wizard, a line with how many jobs and triggers are on, Quit. Click opens the window.
- **First close.** A system notice once: "Factory Wizard is still running your jobs. Quit from the tray icon."
- **One Wizard.** `requestSingleInstanceLock` per data folder. Starting it again opens the window of the one that runs. Jobs never run twice.
- **Start at login.** Off by default, a Settings switch. Windows and Mac use the login item (per user, no admin). Linux writes `~/.config/autostart/factory-wizard.desktop`. It starts with `--background`: no window, tray only. Hidden in the Store build, which can't register login items this way.
- **Notices while hidden.** A system notice when a thread asks a person, or a job pauses after 3 fails. Click opens the window.
- **Kept on this computer** in `background.json` in the app's data folder, like `updates.json`.
- **Sign-out after idle** works as today. Tool jobs need no agent sign-in, so they keep running. Triggers that start agents need the agent signed in: set `sign_out_after_minutes: 0` for overnight triggers, as for the night shift today. The docs say so.
- **Quit** from the tray, or an update install, runs the same cleanup as closing does today.
- **Linux** desktops without a tray (plain GNOME) show no icon. There close quits, unless start at login is on.

## Zones and autonomy

`wizard/` (Wizard code) and `docs/`. No new access: jobs keep the same gate, connectors, proxy and log.

## Open questions

- [x] Default for keep running: on, when something is set to run. (Recommended, taken overnight.)
- [x] Start at login: off by default. (Recommended.)
- [ ] Later: a headless runner for a company server (option 2), if adopters ask.
