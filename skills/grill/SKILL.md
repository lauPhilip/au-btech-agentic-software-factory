---
name: grill
description: Test an idea or issue against the company intent in factory/intent.yaml before any agent time is spent on it, and give a verdict of go, reshape or kill. Use before Propose, or when someone asks whether an idea is worth building.
metadata:
  owner: "@lauPhilip"
  version: "1"
  status: active
  review_by: "2027-06-11"
---

# Grill

An idea that cannot survive a few hard questions should not get hours of agent time. This skill checks an idea against `factory/intent.yaml` and ends with one verdict: **go**, **reshape** or **kill**.

The way of asking follows Matt Pocock's [grilling skill](https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling) (MIT): ask in rounds, give your own recommended answer with each question, and look up facts yourself instead of asking for them.

## Steps

1. Read `factory/intent.yaml`. If it is missing, say so and stop: there is nothing to grill against.
2. Read the issue or idea. Restate it in one or two sentences.
3. Look up what you can yourself: the code it touches, related issues, earlier decisions in `factory/decisions/`, metrics in `docs/metrics.md`.
4. Ask the questions below in one numbered round, each with your recommended answer. Wait for the person's answers. Ask a follow-up round only where an answer opened a new question.
5. Write the result (format below) as a comment on the issue, or as the "Fit with intent" section of the proposal.

## Questions

1. **Bet.** Which bet in the intent does this serve, concretely? Which goal and metric should move?
2. **Trade-off.** If we say yes to this, what do we say no to or put off?
3. **Non-goals.** Which non-goal is it closest to breaking?
4. **Principles.** Does it go against any principle?
5. **Cheapest test.** What must be true for it to work, and what is the cheapest way to test that first?
6. **Kill criteria.** What result, by when, would make us stop? Write it as a number and a date.
7. **Risk.** Does the risk fit the `risk_appetite`?

## Verdict

- **go:** it serves a bet, breaks no non-goal, and has kill criteria. Propose may start.
- **reshape:** it is worth doing in another form. Say what to change, then grill the new form.
- **kill:** it serves no bet, breaks a non-goal, or the risk is too high. Say which, in one sentence.

People decide; the verdict is advice. A person can overrule it, and the overruling is logged.

## Result format

```markdown
## Fit with intent

- **Verdict:** go | reshape | kill
- **Bet and goal:** <bet> → <goal> (<metric>)
- **Says no to:** <what we put off>
- **Closest non-goal:** <non-goal, or none>
- **Cheapest test:** <test>
- **Kill criteria:** <number and date>
- **Why:** <one or two sentences>
```
