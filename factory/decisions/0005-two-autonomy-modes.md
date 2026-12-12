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

The autonomy map used levels 0 to 5. People found six levels hard to explain, and the Wizard only used three cut points. After two days, docs, tooling and wizard each had over 20 merged agent PRs. All were approved and none were reverted.

## Decision

Each zone is **manual** or **auto**. In manual, a person approves each edit and command. In auto, the agent goes ahead, but still asks on sensitive things. These are: files in a manual zone, irreversible connector tools, paths outside the worktree, network fetches, and commands on `sensitive_commands`. Secrets stay closed to agents.

Docs, tooling and wizard start in auto. Governance, domain, integrations and unknown files start in manual.

## Evidence needed to switch to auto

A zone may switch to auto after 20 merged agent PRs in that zone. At least 90% must be approved, and none reverted. Record the switch in a new decision file. A revert is a reason to go back to manual.

## Consequences

Approval cards only appear for manual zones and sensitive actions, so people see fewer, more meaningful questions. Each switch still leaves a decision on record for the research data.
