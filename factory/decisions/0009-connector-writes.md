---
id: ADR-0009
title: "Write tools for business connectors"
status: accepted
date: 2026-12-16
decision-makers: ["@lauPhilip"]
---

# 0009: Write tools for business connectors

## Context

Our business connectors only read. Lau asked for write tools, such as creating an invoice draft or updating a ticket, each behind an approval. See `specs/connector-writes/proposal.md`.

## Decision

Seven connectors get two write tools each: drafts, new records, comments and field updates that a person can change back. They sit under `write` in `connector.yaml`, so the Wizard asks a person before each call in manual and auto zones. Tool jobs may call them only in an auto zone.

Writes stay off until the person sets `<NAME>_WRITES` to `on` in the Connect form. Do that for a test or sandbox account only. Nothing that books, sends, pays or deletes is built.

## Consequences

Agents can prepare work in business systems, and a person still approves each change. Jira, ServiceNow and HubSpot now cover the lethal trio on their own. A project that adds one needs `allow_trio` and a decision record. Irreversible tools need a new decision.
