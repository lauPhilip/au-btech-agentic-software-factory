---
name: propose
description: Write a researched proposal for a change before any code. Use at the Propose station, or whenever someone asks what it would take to build something.
metadata:
  owner: "@lauPhilip"
  version: "1"
  status: active
  review_by: "2027-06-11"
---

# Propose

A proposal lets a person decide whether and how to build something before any code exists. It is short, researched and makes a recommendation.

## Steps

1. Read the issue and restate the problem in two or three sentences. If it is unclear, say so in Open questions rather than guessing.
   If `factory/intent.yaml` exists and the issue has no grill result yet, run the [grill skill](../grill/SKILL.md) first. Stop on a kill verdict.
2. Search for existing work before designing: open-source projects, standards, libraries, and patterns already in this repository. Open each source you cite; a search snippet is not a source. Note each one's licence.
3. Look in `domain/` for topics the issue touches. Read their `rules.md` and `examples.md`, and list the examples that apply.
   Name the topic in the proposal, so the Verify station gets the same examples.
4. Read `factory/autonomy.yaml` and list the zones the change would touch, with their levels.
5. Write two or three real options, plus "do nothing". For each: what it is, rough size, main risk.
6. Recommend one option and say why in a few sentences.
7. Copy `specs/templates/proposal.md` to `specs/<yyyy-mm-dd>-<short-name>/proposal.md` and fill it in.

## Quality bar

- Reuse is the default. Building from scratch needs a stated reason.
- Every claim about an outside project has a link.
- The change fits in pull requests of at most 8 files; if not, say how it splits.
- It has kill criteria: a number and a date.
- No option breaks a `never` example from `domain/`.
- Under one page. A person should decide in five minutes.
