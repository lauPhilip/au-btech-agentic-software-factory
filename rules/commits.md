---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Commit and pull request rules

| Rule | Enforced by |
| --- | --- |
| Each commit touches 2 to 3 files (a moved file counts once) | `factory check commits` in CI |
| A pull request changes at most 8 files | `factory check pr-size` in CI |
| A commit message starts with a tag in parentheses, such as `(add):` | `factory check commits` in CI |
| Every commit has a `Co-authored-by:` trailer naming the accountable human | `factory check commits` in CI |

## Tags

- `(add):` new files or features
- `(fix):` bug fixes
- `(refactor):` restructuring without changing behaviour
- `(test):` tests only
- `(docs):` documentation only
- `(chore):` tooling, dependencies, configuration

## Accountability

The `Co-authored-by:` trailer names the person who directed the work and is accountable for it. An agent's own trailer may be added as well, but never replaces the human one.

## Bots

Commits authored by `dependabot[bot]` on a pull request that Dependabot opened are exempt from the file count and co-author rules, because a bot cannot name a human co-author and a grouped update touches as many files as it needs. They must still start with a tag; Dependabot is configured to use `(chore):`. The person who merges a Dependabot PR is accountable for it. CI passes the PR opener to the check as `PR_OPENER`, because anyone can set a git author name but nobody can open a PR as Dependabot. A bot-named commit on someone else's PR, or in a local run, gets no exemption. Dependabot ignores major versions of `@types/node`, so the types match the oldest Node version in `engines` (22) that CI runs; raise both together in one PR. Other bots are exempt only when added to `EXEMPT_BOTS` in `src/checks/commits.ts` through a reviewed PR.

## Copier setup and updates

Copier writes the whole factory into an adopter's repository at once. A commit or pull request that adds or changes `.copier-answers.yml` is that setup (or a `copier update`), so it is exempt from the file count and the 8-file limit. It still needs a tag and a `Co-authored-by:` trailer. Keep your own changes out of it, in a pull request of their own.

## Why small changes

Small commits and pull requests keep review real. A reviewer who sees 8 files can read them; a reviewer who sees 80 approves on trust.
