---
id: ADR-0007
title: "No proof, no pull request"
status: accepted
date: 2026-12-15
decision-makers: ["@lauPhilip"]
---

# 0007: No proof, no pull request

## Context

Green checks say the code builds and old tests pass. They do not say the change does what the issue asked. Verify was optional, and its evidence was free text. See `specs/proof/proposal.md`.

## Decision

Each thread gets a numbered list of criteria from the issue, the proposal and the domain examples. Verify must name proof for each one. The Wizard checks that proof itself.

A test counts when it fails on the old code and passes on the new code. In a legacy zone, a test that pins old behaviour also counts. A command counts when the verifier ran it and it ended well. The Wizard runs it again when the gate allows.

The Wizard writes a proof record for the commit. Without a current record, no draft PR opens. A person may override that with a reason, and the override is logged. Criteria with no proof are gaps. Gaps add a `done-with-gaps` label in manual runs. They hold auto runs before the PR.

## Consequences

Reviewers see what was proven and what was not, per criterion. Weak tests show up as "always green". Auto runs cannot ship unproven work. The research data shows how often proof was missing, and where.
