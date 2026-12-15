---
id: ADR-0006
title: "Issue triggers start work only where the loop has earned it"
status: accepted
date: 2026-12-15
decision-makers: ["@lauPhilip"]
---

# 0006: Issue triggers start work only where the loop has earned it

## Context

Lau wants the factory to pick up new issues by itself. The repo is public, so anyone can open an issue, and issue text can try to steer an agent. A trigger on a weak loop would also make bad PRs faster. See `specs/issue-triggers/proposal.md`.

## Decision

The Wizard polls GitHub while it is open. A gate runs before any agent reads an issue. It lets in authors with write access, or issues a person with triage rights labelled. Edits never restart a thread.

A trigger may start a thread only in zones at the factory stage. That means Verify accepted 8 of the last 10 threads and the zone is auto. Other zones get classify only. Two Verify rejects in a row, or a revert, pause the trigger.

After a draft PR, a reviewer agent and the author loop for at most 3 rounds. Then the PR gets `needs-human` and stops. A person always merges. Suggested lint rules are draft PRs, never applied by the factory.

## Consequences

Triggers grow with trust, zone by zone, and fall back on their own when quality drops. Every fire and skip is logged. The research data then shows when and why a team let the factory start work.
