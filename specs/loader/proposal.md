# Proposal: a loading animation instead of loading text

Tracking issue: #1195 (then #1196, #1197). Asked by Lau on 2026-12-16. Approved on 2026-12-16 (option C).

Proposal with live demos: https://claude.ai/artifact/22CywArttgsBZwvqKpyauP

## Problem

Twelve places in Factory Wizard show text like "Loading environments…" or "Checking…" while they wait. Text that changes to other text is easy to miss, and it does not look like the rest of the retro desktop.

## Options

| Option | What it is | Fit |
| --- | --- | --- |
| A. Pixel hourglass | The classic desktop wait sign, sand runs down in 5 steps | Clear, but new art to keep up |
| B. Block marquee | A block slides in a sunken track | Looks like the Run all checks bar |
| C. Block ticker | The 3 blocks a working thread already shows | Reuses what we have; smallest |

## Decision

Lau picked C. One helper, `wizard/ui/loader.ts`, with its layout in `_loader.scss`, gives the ticker to every place that waits, and to working threads.

- `loader(label)`: the ticker in a `role="status"` span, the words as hidden text for screen readers.
- `busy(label)`: the ticker inside a button, which also gets `aria-busy`.
- `note(text)`: the ticker next to a visible line, where the words say more than "loading" (Deliver, Readiness).
- The motion rules stay: the blocks move in `_motion.scss`, `steps()` timing, off when Settings > Motion is Off or the computer asks for reduced motion.

## Plan

1. The helper and its tests; Numbers uses it.
2. Night, Context, Triggers, Deliver and Replay.
3. Agents, GitHub sign-in, Updates and Readiness.
