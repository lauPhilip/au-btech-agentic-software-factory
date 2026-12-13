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

## Rules

- All keyframes live in `wizard/ui/styles/_motion.scss`.
- Only transform, opacity and colour move. Nothing changes layout.
- Feedback takes 200 ms or less and never blocks a click.
- Settings > Motion: System (default), On, Off. System follows the computer's reduce motion setting.
- Animations pause while the window is hidden.

## Tests

- `test/motion.test.ts`: the setting, the state to motion mapping and the built styles.
- `test/feature/motion.feature.test.ts`: the real Wizard, with motion on, off and reduced.
- Each feature test answers every card and waits for the lead to be idle before it ends. On Windows a busy lead keeps the temp repo locked.
- A check waits for its element, then reads its animation name, and says the Motion setting if the name is wrong.
