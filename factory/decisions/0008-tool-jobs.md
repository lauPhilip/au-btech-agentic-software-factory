---
id: ADR-0008
title: "Company tools and tool jobs"
status: accepted
date: 2026-12-15
decision-makers: ["@lauPhilip"]
---

# 0008: Company tools and tool jobs

## Context

Companies want agents to use their own scripts, and want some tools to run on a schedule without an agent. See `specs/company-tools/proposal.md`.

## Decision

A connector may list scripts in `tools.yaml`. One built-in MCP server offers them as tools. Scripts run without a shell, and every input must match its pattern first.

A trigger with `then: tool` calls one connector tool every few minutes, with no agent. The gate checks each run. Read tools run. Write tools run only when the `integrations` zone is auto. Irreversible and deny tools never run. Every run is logged.

## Consequences

Companies add tools without writing server code, and the usual tool classes still apply. Simple jobs cost no model run. No person watches a job, so a job is added only by a reviewed change to `factory/wizard.yaml`. Switching the zone to manual stops write jobs at once.
