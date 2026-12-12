---
id: ADR-0001
title: "Start governance and integration zones at autonomy level 1"
status: superseded
superseded-by: ADR-0005
date: 2026-12-09
decision-makers: ["@lauPhilip"]
supersedes: []
---

# 0001: Start governance and integration zones at autonomy level 1

Superseded by ADR-0005. Zones now use two modes: manual and auto.

## Context

The template is new and has no history of agent work to judge from. Governance files and connectors decide what agents are allowed to do, so mistakes there widen access for every later change.

## Decision

Governance and integration zones start at level 1: agents stop after every station. Tooling starts at level 2, and documentation at level 3.

## Evidence needed to widen

A zone moves up one level after 20 merged agent PRs in that zone with an approval rate of at least 90% and no revert, recorded in a new decision file.

## Consequences

Work on governance is slower, and every step leaves a human decision on record. Those records are also research data on how autonomy is widened over time.
