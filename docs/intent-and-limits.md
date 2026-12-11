# Intent and limits

Agents are fast, so they can spend a lot of time on the wrong thing. This page covers the limits that keep them on course.
They are the company intent, the grill step, budgets, the stop switch, decision latency and an agent per station.
The plan behind them is in [specs/intent-and-limits](../specs/intent-and-limits/proposal.md).

## Company intent

`factory/intent.yaml` says what the factory is for. It lists up to five goals, each with the metric that should move.
It also lists the bets you try now, your principles, your non-goals and your risk appetite.

- `owner` writes it, and `approved_by` signs it off. That is usually a business lead.
- `review_by` is the date someone looks at it again.
- `npm run factory -- check intent` fails when a bet names a missing goal or the review date has passed.

The file is optional. Replace the template's own intent with your company's.

## Grill before you build

The [grill skill](../skills/grill/SKILL.md) tests an idea against the intent before any agent time goes into it.
It asks a few hard questions, one at a time, and ends with one verdict:

| Verdict | What happens |
| --- | --- |
| go | The idea goes to the Propose station. |
| reshape | The issue gets a comment with what to change. |
| kill | The issue gets a comment, the `killed` label, and is closed as not planned. |

In Factory Wizard, press **Grill an issue** in the lead's window. The Wizard posts the result and logs `intent.grilled`.
The proposal template has "Fit with intent" and "Kill criteria" sections for the result.

## Budgets

A budget caps how much agent time one thread, or one day, may use. Set it in `factory/wizard.yaml`:

```yaml
budget:
  thread_minutes: 60
  thread_tokens: 0
  day_minutes: 0
```

- `thread_minutes` is agent minutes per thread. The default is 60.
- `thread_tokens` is tokens per thread, if the agent reports them. 0 turns it off.
- `day_minutes` is agent minutes for all threads on this computer per day. 0 turns it off.

When a thread reaches its cap, the Wizard stops the turn and logs `budget.hit`. The thread shows as blocked.
A person presses **Add budget** to go on, or stops the thread.
When the day's minutes are used up, no new thread starts until tomorrow. That includes the night shift.

## Stop switch

**Stop all** in the Wizard's menu stops every running turn and closes queued threads.
No new thread starts, and the night shift waits, until someone presses **Resume**.
The Wizard logs `factory.stopped` and `factory.resumed`.

For a company-wide brake, commit a file called `factory/STOP` to the repo. Its first line is the reason.
Every Wizard checks for it before a thread starts and every 15 seconds. Only deleting the file lifts the brake.

## Decision latency

`npm run factory -- metrics` shows how long work waits for people. It gives the median wait for each kind of decision.
Examples are a permission answer, a proposal decision, help after a block, and Resume after a stop.
See [Metrics](metrics.md) for the full list.
Long waits show where to change who decides, not where to add agents.

## An agent per station

Each station can use its own agent. Set `stations` in `factory/wizard.yaml`:

```yaml
stations: { propose: claude, implement: local, verify: codex }
```

The lead names the station when it starts a thread. A station you leave out uses the project's agent.
A different agent at Verify gives a more independent check.
