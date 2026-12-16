---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Test rules

| Rule                                                                                 | Enforced by                                                                                                                     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Extend an existing test before writing a new one                                     | Review, with CI listing every new test file in the PR summary                                                                   |
| New behaviour has a test that fails without the change                               | Review, with evidence in the PR                                                                                                 |
| Every feature has unit tests and a feature test                                      | Review, with CI running `npm test` and `npm run test:feature`, and listing source changes with no test change in the PR summary |
| Tests never call production systems                                                  | Connector sandbox credentials only                                                                                              |
| Tests pass from any folder, also a Wizard worktree with no `node_modules` of its own | The Wizard's check runner, which runs them in the thread's worktree                                                             |

## Extending first

Before adding a test file, search for the test that already covers the module or behaviour, and add cases there. Write a new test file only when no existing test fits, and say why in the pull request.

## Unit and feature tests

Every feature needs both. A change to a feature updates both, or says in the pull request why one is not needed.

- **Unit tests** cover its logic, in `test/*.test.ts`. Run them with `npm test`.
- **A feature test** uses it the way a person does, and checks what the screen shows and what lands on disk.
  - Factory Wizard: `test/feature/*.test.ts` open the built app on a temp repo with Playwright (`test/feature/wizard.ts`) and click through it. Run them with `npm run test:feature`. On Linux without a display, `wizard.ts` starts its own Xvfb and waits until it is ready. To commit in a thread worktree, use `commitAll`: it retries while the Wizard holds the git lock. For drag and drop, use `drag`: it fires the drag events, since real mouse drags flake on Windows. To wait for a log line, use `until`, and wait for the last line you assert, not an earlier one.
  - The `factory` CLI: `test/cli*.test.ts` run it as a command on a temp repo (helpers in `test/cli-repo.ts`).

Feature tests use the fake ACP agent in `test/feature/fake-agent.mjs`, never a real model or account.

## Evidence

Paste the failing run before the fix and the passing run after it, or link to the CI runs.

A test that runs commands puts their output in its assert message, so a CI failure shows why.
