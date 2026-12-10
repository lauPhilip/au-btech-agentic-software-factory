# Test rules

| Rule | Enforced by |
| --- | --- |
| Extend an existing test before writing a new one | Review, with CI listing every new test file in the PR summary |
| New behaviour has a test that fails without the change | Review, with evidence in the PR |
| Every feature has unit tests and a feature test | Review, with CI running `npm run test:feature` |
| Tests never call production systems | Connector sandbox credentials only |

## Extending first

Before adding a test file, search for the test that already covers the module or behaviour, and add cases there. Write a new test file only when no existing test fits, and say why in the pull request.

## Feature tests

A feature test runs the real flow end to end, the way a person uses it. For Factory Wizard features, the tests in `test/feature/` start the built app on a fresh test repo, click through it over the Chrome DevTools Protocol (`test/feature/cdp.ts`), and check what the UI shows and what lands on disk. They use a fake ACP agent (`test/feature/fake-agent.mjs`), so they need no account and never call a model. Run them with `npm run test:feature`. On Linux without a display they run under `xvfb-run`.

## Evidence

Paste the failing run before the fix and the passing run after it, or link to the CI runs.
