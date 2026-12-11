---
id: ADR-0004
title: "Run CodeQL on every pull request"
status: accepted
date: 2026-12-10
decision-makers: ["@lauPhilip"]
supersedes: []
---

# 0004: Run CodeQL on every pull request

## Context

OpenSSF Scorecard flagged the SAST check (issue #63, triage in #67): no static analysis ran on pull requests. Agents write most of the code here, so a scanner that does not depend on the agent's own judgement is a useful extra gate.

## Decision

Add `.github/workflows/codeql.yml` as an advanced setup, not the repository's default setup, so that teams who copy the template get the same workflow. It analyses `javascript-typescript` and `actions` on pull requests, on pushes to `main` and weekly, with a read-only token plus `security-events: write`.

## Consequences

Every pull request gets a CodeQL result in code scanning. The Scorecard SAST score rises as merged pull requests carry CodeQL runs. CodeQL findings are not yet a required check; that is a ruleset setting (issue #65).
