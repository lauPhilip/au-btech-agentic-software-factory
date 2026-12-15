# Proposal: merge order across repos

Tracking issue: #931. Asked by Lau on 2026-12-15. Built overnight with these defaults, as Lau asked.

Proposal page: https://claude.ai/artifact/VpCYhg6SzXoHgM5U7dVfmD

## Problem

A linked change spans repos, with one thread and one pull request per repo (#459). The pull request body only says "merge in order". Nothing stops a part from merging before the part it needs.

## Existing work to reuse

| Project or pattern | Link | What we reuse |
| --- | --- | --- |
| Zuul gating | https://zuul-ci.org/docs/zuul/8.0.0/gating.html | The `Depends-On: <url>` line |
| Mergify merge protections | https://docs.mergify.com/merge-protections/builtin | The same line in the pull request body (paid service) |
| GitLab merge request dependencies | https://docs.gitlab.com/user/project/merge_requests/dependencies | The idea; it is a Premium feature |
| GitHub required status checks | https://docs.github.com/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches | The only free way to block a merge |

## Options

1. **Depends-On lines and a required check.** The check stays red until every named pull request is merged, so GitHub refuses the merge. Free, and works when the Wizard is closed.
2. **The Wizard merges the parts in order.** Breaks our rule that agents and the Wizard never merge.
3. **Do nothing.** People must read the body and get the order right.

## Recommendation

Option 1:

- The lead names the parts that go first with `after` on `start_thread`. A cycle is refused.
- Each pull request body gets one `Depends-On: <url>` line per part it needs. A part can't open its pull request before those parts have one.
- `factory depends-on` reads the body and asks GitHub whether each named pull request is merged.
- A `depends-on` job runs it in the Copier `factory.yml` and in our `ci.yml`.
- When a part merges, the Wizard re-runs the job on the parts that wait on it.

## Decisions

- No `after` means the parts are free, like today.
- The check is not required by default: Copier can't change GitHub settings, so the docs say how.
- A dependency closed without merging keeps the check red.
- A repo the check can't read keeps it red and says so; the docs show a read-only token.
- The Wizard still never merges.

## Plan

1. #932: this proposal.
2. #933: `after`, cycle check and `Depends-On` lines in the Wizard.
3. #934: `factory depends-on` check.
4. #935: `depends-on` job in the workflows, and docs.
5. #936: the Wizard re-runs the check when a part merges.
