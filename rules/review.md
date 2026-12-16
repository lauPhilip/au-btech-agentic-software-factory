---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Review rules

A human reviews and merges every pull request. Agents never approve or merge.

## The author provides

- a link to the approved proposal
- evidence that the change works: test output, screenshots or recordings
- the Proof section from Factory Wizard: one line per criterion, and any gaps
- the autonomy mode of each zone the change touches
- any new connector tool or permission the change needs

## The reviewer checks

- [ ] The change matches the approved proposal
- [ ] Evidence comes from the real artifact, not a self-report
- [ ] Every criterion is proven, or its gap is named and accepted
- [ ] Every rule check in CI passes
- [ ] The zone's CODEOWNER has approved changes in that zone
- [ ] Nothing widens an agent's access without a decision record in `factory/decisions/`

## Requesting changes

Point to the rule or the evidence that is missing. If the same correction comes up twice, propose turning it into a check.
