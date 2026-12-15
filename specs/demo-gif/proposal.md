# Proposal: Demo GIF of Factory Wizard

- **Author:** Claude
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved

## Problem

People who find the repo can't see what Factory Wizard does without installing it. A short GIF in the README and on the release page, and a trailer on the Microsoft Store page, shows it in about 30 seconds.

## Kill criteria

Drop the GIF if it goes over 5 MB or no longer matches the app after a UI change and nobody reruns it.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Wizard feature test harness | `test/feature/wizard.ts` | `makeRepo`, Playwright `_electron` | Apache-2.0 |
| Fake ACP agent | `test/feature/fake-agent.mjs` | Shape of the scripted demo agent | Apache-2.0 |
| ffmpeg | https://ffmpeg.org | Screen capture, GIF palette, Store MP4 | LGPL/GPL, not shipped |

## Domain examples

None.

## Options

1. **Script the recording with the real app and a scripted agent:** same result every run, rerun after UI changes. Linux only (Xvfb, ffmpeg).
2. **Record by hand with a real agent:** looks live, but can't be redone the same way and spends tokens.
3. **Do nothing:** keep the still screenshot.

## Recommendation

Option 1. `npm run demo:gif` writes `docs/images/wizard-demo.gif` (1280x800, 10 fps, 64 colours, about 1.2 MB) and a 1920x1080 MP4 trailer and thumbnail for the Store in `.factory/demo/`.

Story: ask the lead to show invoice dates as 20.11.2026, Start the thread, Allow `npm test`, open Diff and checks, Run all checks, Verify.
