# Proposal: Wizard performance and quality

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved

## Problem

Lau asked what to improve in the Wizard's speed and quality. Parent issue #893. Full write-up: https://claude.ai/artifact/LD2Df5fRpKU5DogSD8Zyhq.

The app itself is fast. The weak spots are around it: an old Electron, flaky tests, a slow Windows job and a broken bench.

## Measured on main (85350fe)

4-core Linux, fake agent, median of 3 runs.

| What | Now | Verdict |
| --- | --- | --- |
| Open until a project can be picked | 0.92 s | Fine |
| Open a page from the Desktop | 90 to 160 ms | Fine |
| Memory after start, after the lead, after 100 messages | 440, 556, 623 MB | No leak |
| Memory over 5 threads | 620 MB, flat | No leak |
| Unit tests | 335 in 25.5 s | OK |
| Feature tests | 103 in 3 min 40 s; one waits 120 s | Slow |
| CI jobs | Windows 6.3 min, features 4.1, checks 1.2 | Windows is slowest |
| CI runs since 12 Dec | 23 of 97 failed | Flaky |
| Electron | 42 (newest is 45) | Out of support |

## Plan

One issue and one PR each.

1. Electron 45 and safe patch bumps; fix the Dependabot config (#894).
2. Fix the flaky Verify screenshot test on Windows (#895).
3. Fix five other flaky tests at the cause (#896).
4. `npm run flakes` lists tests that failed and later passed on CI (#897).
5. Fix `npm run bench`, add memory and a soak mode, run it weekly on Windows (#898).
6. A short test-only idle limit for the sign-out test; `startThread` skips the card wait in auto mode (#899).
7. An opt-in pre-push hook runs the fast checks on changed files (#900).
8. Electron fuses and a Content Security Policy for the main window (#901).
9. V8 compile cache, merged only if Windows start time drops (#902).

## Decisions

Lau approved all items on 2026-12-15 with these answers:

- Move to Electron 45 now.
- Fix flaky tests at the cause. No automatic retries.
- A short idle limit set by an env var is fine for tests.
- A weekly Windows bench run gives Windows numbers.

## Not worth doing now

- Caching Markdown or a virtual list: 500 messages re-read in under 1 ms.
- Lazy-loading the terminal: tried on 2026-12-11, no gain.
- Leaving Electron: a big rewrite, and the app is fast enough.
