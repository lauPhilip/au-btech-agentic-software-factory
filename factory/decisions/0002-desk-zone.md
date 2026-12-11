---
id: ADR-0002
title: "Add a desk zone at autonomy level 2 for Factory Desk"
status: superseded
date: 2026-12-10
decision-makers: ["@lauPhilip"]
supersedes: []
superseded-by: ADR-0003
---

# 0002: Add a desk zone at autonomy level 2 for Factory Desk

## Context

Factory Desk (`specs/desk/proposal.md`, issue #27) is a local app that runs agents and answers their permission requests from the autonomy map. Its code is tooling, but it is the part that turns zone levels into real allow and deny decisions.

## Decision

Add a `desk` zone for `desk/**` at level 2 with gates `ci` and `human-review`, the same as `tooling`. The Desk's configuration lives in `factory/desk.yaml`, so it stays in the governance zone at level 1.

## Evidence needed to widen

As in 0001: 20 merged agent PRs in the zone with an approval rate of at least 90% and no revert.

## Consequences

Agents can build the Desk UI and server in small reviewed steps, while changes to which agent it runs or how it is configured still stop for a human after every station.
