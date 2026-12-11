# Metrics

What to measure so that decisions about agent autonomy rest on evidence. All of these can be computed from the repository and its pull requests; none needs data from outside the adopting company.

| Metric | Definition | Used for |
| --- | --- | --- |
| Proposal approval rate | Approved proposals ÷ proposals opened, per zone | Whether agents understand the work |
| First-pass verify rate | PRs verified on the first `/verify` ÷ PRs verified | Quality before human review |
| Merge approval rate | Agent PRs merged without requested changes ÷ agent PRs merged | Widening a zone's autonomy |
| Rework | Follow-up commits after the first review, per PR | Hidden review cost |
| Revert rate | Agent PRs reverted within 30 days ÷ agent PRs merged, per zone | Escaped defects, and whether a zone's level should change |
| Lead time | Issue labelled `factory` to PR merged | Whether the factory helps |
| Decision latency | Median wait for each kind of human decision: a permission answer, a proposal decision, a person after a block (repair stop or budget pause), Resume after a stop. Plus hand-offs per thread: answers, decisions, follow-ups and budget raises | Where work waits for people, not for agents; the organisation's own speed |
| Rules turned into checks | Rules in `rules/` with an automated check ÷ all rules | How much is enforced by structure |

## Compute them

```bash
npm run factory -- metrics          # a table
npm run factory -- metrics --json   # the same as JSON
```

The command reads the Wizard event logs in `.factory/wizard/` and the git history. Factory Wizard shows the same numbers in the Numbers tab of the projects column. Today it computes:

| Measure | From |
| --- | --- |
| Proposal approval rate | `proposal.decision` events |
| Check failure rate | `checks` events |
| Time waiting for a person, blocked and queued | `thread.state` and `thread.dequeued` events |
| Tokens and agent time per thread, and per zone | `agent.usage` events; a thread counts for every zone its tool calls touched |
| Revert rate | revert commits (`This reverts commit`) against merged pull requests in git |
| Rules turned into checks | rows in `rules/*.md` not enforced by review |

Merge approval rate and lead time need pull request data from GitHub. They show "needs GitHub" until the command reads it. Tokens show only when the agent reports them; local models still report agent time. A cost in money shows only when the agent sends one. The factory never guesses prices.

## Baseline from before the factory

A pilot needs to know whether the factory changed anything. `--before` compares the git history before the date the factory was adopted
with the time since. It needs no event log and no GitHub calls, so it also works on a team's history from before the template existed.

```bash
npm run factory -- metrics --before 2026-09-01             # 90 days before, and since
npm run factory -- metrics --before 2026-09-01 --days 180  # a longer baseline
```

| Measure | From |
| --- | --- |
| Pull requests merged, and per week | merge commits ("Merge pull request #N") and squash commits ending in "(#N)" |
| Median lead time | a change's first commit to its merge |
| Median size | lines added plus removed |
| Reverts and revert rate | commits that say "This reverts commit" |

Pick the date before the first factory change, and keep it in the pilot's decision record so later comparisons use the same one.

## Follow-up after a merge

Revert rate and reopened issues come from `factory follow-up`. It reads reverts from git (`This reverts commit <sha>`) and finds the original PR and its strictest zone. With the GitHub CLI signed in, it also reads reopened issues and the PR that closed them before. Rollbacks from `factory deliver` are logged as `deploy.rolled_back`. All of these go into `factory export-events`.

```bash
npm run factory -- follow-up              # reverts and reopened issues
npm run factory -- follow-up --no-github  # reverts only, offline
```

## Research use

These metrics describe how an organisation senses, seizes and reconfigures around agents. Adopters who take part in research share them only with consent, aggregated and anonymised, under the study's data management plan. The factory never sends metrics anywhere by itself.

What the factory records for a case study, and how to export it, is in [Research use](research.md).
