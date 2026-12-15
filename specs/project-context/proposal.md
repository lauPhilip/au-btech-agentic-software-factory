# Proposal: project context for the lead

Tracking issue: #827. Asked by Lau on 2026-12-15. Approved on 2026-12-15. Built on 2026-12-15, except the Share button (#835).

Proposal with a live mock: https://claude.ai/artifact/FrZEy6LXPf9qTQGg2dvZr5

## Problem

Each project has `context.md`, `notes/` and a `review_by` date. Only the lead sees them, and only in its first message. A long chat can lose that message when the agent compacts it. There is no screen to edit the context and no size limit. Claude agents also skip AGENTS.md, since the Wizard loads only user settings so that project hooks cannot run.

## Existing work to reuse

| Pattern | What we reuse |
| --- | --- |
| AGENTS.md and CLAUDE.md | Short standing rules that the agent reads at every start |
| Claude Agent SDK system prompt append | Text that stays through compaction |
| SFF-RFC-0001 memory | Context in the repo with a review date |
| Our `review_by` and `read_context` | The review nudge and the lead's read tool |

## Options

1. **Lead only, lead picks for threads.** The lead gets all of the context. A thread gets only the items the lead names.
2. **Everyone gets everything.** Simple, but every thread pays for text it may not need.
3. **Files only, no Wizard screen.** No new UI, but people must edit YAML and Markdown by hand.

## Recommendation

Option 1. Lau does not want context rot in threads: the lead's job is to give each thread what it needs.

## Decisions

- Items: the brief (`context.md`), notes (`notes/*.md`), rule files (a `context:` list in `project.yaml`) and my notes (only on this PC).
- The lead gets the whole block at every start and restart, read fresh from disk. On Claude it goes in the system prompt; other agents get it at the top of the first message.
- `start_thread` takes an optional `context` list of item names. The Wizard adds those items word for word under the brief.
- A running lead hears "Project context changed" on its next message.
- Cap: 24 KB in all, 8 KB per file. Rule files must exist and may not sit in a closed zone.
- Mark reviewed sets `review_by` 90 days out. Share opens an issue and a draft pull request.
- AGENTS.md is a default rule file for new projects.

## Plan

See `tasks.md`.
