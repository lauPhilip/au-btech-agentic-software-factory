# Proposal: Wizard animations

- **Author:** Claude
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-13
- **Status:** approved

Tracking issue: #674. Proposal with live demos: https://claude.ai/artifact/DMWx1oaXjNkiGSU12jsgp6

## Problem

Factory Wizard has no motion. A state change (an agent starts work, checks run, an agent waits for you) only changes a text label, so it is easy to miss.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| CSS `steps()` timing | https://developer.mozilla.org/en-US/docs/Web/CSS/easing-function/steps | Stepped, pixel-like motion | n/a |
| `prefers-reduced-motion` | https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion | Turn motion off when people ask | n/a |
| WCAG 2.3.1 | https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold | Never more than 3 flashes a second | n/a |
| 80s desktop software | n/a | Zoom outlines, block carets, flashing taskbar buttons | n/a |

## Domain examples

None.

## Options

1. **CSS only, stepped, tied to real states:** no library, no start-up cost. Chosen.
2. **An animation library:** more control, but more JavaScript at start-up, against the speed goal.
3. **Do nothing:** states stay easy to miss.

## Recommendation

Option 1. Eleven animations, each tied to a state the Wizard already has:

| # | Animation | State |
| --- | --- | --- |
| 1 | Smoke from the header logo | lead or a thread is `working` |
| 2 | Pixel bar while checks run | Run all checks until `checks` |
| 3 | Icon press and window zoom | open and close a page |
| 4 | Waiting flash, 3 times | a thread or the lead waits for you |
| 5 | Busy ticker, slower when quiet | `working`, `agent.waiting` |
| 6 | Block caret in the lead chat | lead `working` or idle |
| 7 | Lights out | `factory.stopped` |
| 8 | Verify stamp | `verify.verdict` |
| 9 | Plan step tick | `plan` entry `completed` |
| 10 | Budget meter | `agent.usage`, `budget.hit`, `budget.added` |
| 11 | Connection light, Night dusk | `socket`, the Night page |

## Boot screen (added 2026-12-14)

Lau picked "old computer boot" out of four start-up ideas (demos in the same artifact, section `#startup`). The other three leaned too much on the factory picture.

- Green text on black, one line per part the Wizard really loads: repo, setup, rules, connectors, and on the first launch agents and GitHub. Each line says what it found, like `READING RULES ..... 4 ZONES`.
- A part that needs you shows amber with the fix under it, like `FINDING AGENTS ... NONE READY`.
- The screen powers on from a thin line (4 steps) and folds back to one (3 steps) before the desktop shows.
- Full play on the first launch only (`wizard.booted` in local storage). Later starts show one short line, or the full lines if loading takes over 1 s. It closes once all lines are in, or after 6 s.
- It never blocks a click; any key or click skips it.
- Motion Off or reduced: the first launch shows the lines still, later starts show nothing.
- Code: `wizard/ui/boot.ts` and `wizard/ui/styles/_boot.scss` (`_motion.scss` is near the 300-line limit).

## Fun extras (added 2026-12-14)

Seven extras were demoed in the same artifact (section `#extras`). Lau picked two:

- **Screen switch-off on close (#691):** the app squeezes to a line, then a dot, then goes black (360 ms, 5 steps), the mirror of the boot screen. The main process sends `window.closing`, and closes when the UI answers `window.close`, or after 1 s. Motion Off or reduced: it closes at once.
- **Bomb box (#692):** a classic error window with a pixel bomb when a thread stops for good (its repair loop gave up, or its agent crashed). Not for a budget pause. It shows once per failure, not while that thread is open, never takes focus, and offers Open thread and OK. It shakes 3 times (300 ms) and the fuse sparks twice a second. Code: `wizard/ui/bomb.ts`, `styles/_bomb.scss`.

## Rules

- All keyframes live in `wizard/ui/styles/_motion.scss`, and the boot screen's in `_boot.scss`.
- Only transform, opacity and colour move. Nothing changes layout.
- Feedback takes 200 ms or less and never blocks a click.
- Settings > Motion: System (default), On, Off. System follows the computer's reduce motion setting.
- Animations pause while the window is hidden.

## Tests

- `test/motion.test.ts`: the setting, the state to motion mapping and the built styles.
- `test/feature/motion.feature.test.ts`: the real Wizard, with motion on, off and reduced.
- Each feature test answers every card and waits for the lead to be idle before it ends. On Windows a busy lead keeps the temp repo locked.
