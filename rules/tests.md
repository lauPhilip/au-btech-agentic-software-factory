# Test rules

| Rule | Enforced by |
| --- | --- |
| Extend an existing test before writing a new one | Review, with CI listing every new test file in the PR summary |
| New behaviour has a test that fails without the change | Review, with evidence in the PR |
| Tests never call production systems | Connector sandbox credentials only |

## Extending first

Before adding a test file, search for the test that already covers the module or behaviour, and add cases there. Write a new test file only when no existing test fits, and say why in the pull request.

## Evidence

Paste the failing run before the fix and the passing run after it, or link to the CI runs.
