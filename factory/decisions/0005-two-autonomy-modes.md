---
id: ADR-0005
title: "Two autonomy modes: manual and auto"
status: accepted
date: 2026-12-12
decision-makers: ["@lauPhilip"]
supersedes: [ADR-0001]
---

# 0005: Two autonomy modes, manual and auto

## Context

The autonomy map used levels 0 to 5. People found six levels hard to explain, and the Wizard only used three cut points. After two days, docs, tooling and wizard each had more than 20 merged agent PRs with full approval and no revert.

## Decision

Each zone is either **manual** (a person approves each edit and command) or **auto** (the agent goes ahead, but still asks on sensitive things). Sensitive means a file in a manual zone, an irreversible connector tool, a path outside the worktree, a network fetch, or a command on `sensitive_commands`. Secrets stay closed to agents.

Docs, tooling and wizard start in auto. Governance, domain, integrations and unknown files start in manual.

## Evidence needed to switch to auto

A zone may switch to auto after 20 merged agent PRs in that zone with an approval rate of at least 90% and no revert, recorded in a new decision file. A revert is a reason to go back to manual.

## Consequences

Approval cards only appear for manual zones and sensitive actions, so people see fewer, more meaningful questions. Each switch still leaves a decision on record for the research data.
