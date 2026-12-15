# Proposal: issue triggers

Tracking issue: #805. Asked by Lau on 2026-12-15. Plan approved the same day.
Full proposal with a mock of the page: https://claude.ai/artifact/UBv6Pa67nwQNj1TJmy7uWa

## What changes

A **Triggers** page in Factory Wizard. A trigger says when the factory acts, whose issues count, and how far it goes on its own. For example: a teammate opens an issue, and the factory classifies it, starts a thread, opens a draft PR and gets it reviewed.

The Night page becomes one trigger on this page. Its morning report stays as a tab.

## Don't automate a bad loop

A trigger on a weak loop only makes bad PRs faster. Each zone has a trust stage, worked out from data the Wizard already has:

| Stage | When | What a trigger may do |
| --- | --- | --- |
| Low trust | Few threads, or Verify often rejects | Classify only |
| High trust | Verify accepted 8 of the last 10 threads | Classify only |
| Factory | High trust, and the zone is auto (ADR-0005) | Start threads |

Two Verify rejects in a row from triggered threads, or a revert of one, pause the trigger. It goes back to classify only and says why on the Today window.

## How one trigger runs

1. **Look.** Every 2 minutes while the Wizard is open, one GitHub call per repo. It uses ETag conditional requests, so an unchanged answer does not count against the rate limit. On start it catches up from the last look.
2. **Gate.** The author has write access, or a person with triage rights added the `factory` label. Not handled before. Edits never restart a thread. At most 5 a day. No STOP file. An issue that fails the gate never reaches an agent.
3. **Classify.** The lead judges it, as the Classify station does today, and names the zones.
4. **Start.** Only when every zone is at the factory stage. The thread waits for a free slot (`max_threads`).
5. **Check.** Checks, the repair loop, then Verify.
6. **Draft PR.** With "Closes #n" (#79).
7. **Review loop.** A reviewer agent reviews the PR in a fresh session. The author thread fixes the findings, and checks run again. That is one round.

## Review loop

- The reviewer uses the `stations.review` profile, ideally another model than the author.
- Findings use the Verify `Finding:` line format and are posted as PR review comments.
- The loop ends when no major or blocker finding is left.
- It stops early when a round changes nothing, or a finding comes back after a fix.
- After `review_rounds` rounds (default 3), the PR gets the `needs-human` label and a summary comment, and the thread stops.
- A person always merges.
- Rounds per PR show in Numbers. Many PRs at the cap drop a zone back from the factory stage.

## Rule suggestions

Review findings are logged, so `factory lessons` finds repeats, as it does for failed checks. For a repeat, the factory drafts an entry for `factory/conventions.yaml` (#796, #797) or an ESLint rule. It opens it as a draft PR in the governance zone. A person approves it. It is never applied by itself. The code health work (#785) owns the conventions file. This work owns the review loop.

## Why polling, not webhooks

A webhook needs a public address. A PC behind a home or company network has none without a tunnel service, which is a third party. One repo every 2 minutes is 30 calls an hour, out of 5,000.

## Existing work to reuse

| Project or pattern | Link | What we reuse |
| --- | --- | --- |
| GitHub Copilot coding agent | https://docs.github.com/copilot/concepts/coding-agent/about-copilot-coding-agent | Only people with write access start work; output is a draft PR |
| OpenHands resolver | https://docs.openhands.dev/openhands/usage/run-openhands/github-action | A `fix-me` label as the trigger |
| GitHub Agentic Workflows | https://github.github.com/gh-aw/reference/frontmatter/ | Trust write, maintain and admin; a rate limit per user |
| GitHub REST best practices | https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api | Conditional requests; a 304 is free |
| Our night shift, Classify, Verify, repair loop | `wizard/server/` | The whole run after the gate |

## Settings

```yaml
triggers:
  - name: New issues from the team
    on: issue.opened          # issue.opened | issue.labeled | schedule
    from: write               # write | triage | label
    label: factory
    then: start               # classify | start
    max_a_day: 5
    stop_at: review           # verify | review
    review_rounds: 3
```

The old `night_shift` block still loads, as a `schedule` trigger.

## Decisions

- Manual zones: classify only, plus a "Start it" button on the Today window.
- Nothing runs while the Wizard is closed. #89 may change that later.
- Related issues: #78 (issues the lead creates pass the gate as yours), #79 (draft PR, now part of this plan), #89.

## Zones and autonomy

Touches the wizard and tooling zones (auto) and this decision record in governance (manual). It adds no new access: threads still follow each zone's mode.
