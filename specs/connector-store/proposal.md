# Proposal: Connector store, our own connectors in Factory Wizard

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

A connector today is a folder in `integrations/<name>/` that runs a third-party MCP package. Most public MCP servers are worse: they run on the vendor's servers, so company data passes through them. There is also no way to browse connectors or add one to a single project. Issue #163, tracking issue #162.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| MCP TypeScript SDK | https://github.com/modelcontextprotocol/typescript-sdk | Client for the contract check, server for the TypeScript template | MIT |
| MCP Python SDK | https://github.com/modelcontextprotocol/python-sdk | Python template, later | MIT |
| openapi-typescript | https://openapi-ts.dev | Typed clients from a system's own API spec | MIT |
| Official MCP Registry | https://registry.modelcontextprotocol.io | Looked at, not used: no vetting, mostly hosted servers | |
| GitHub MCP Registry | https://github.com/mcp | Model for the browse look and flow | |

## Options

1. **Own connectors in this repo, one contract for every language (chosen):** one folder per system, any language. Safety lives in `connector.yaml`, a contract check, the Wizard gate and a host proxy, not in shared code.
2. **Two shelves with a public registry:** browse the MCP Registry and draft modules from it. Rejected: data would flow through third parties.
3. **Do nothing:** keep the CLI. Fine for us, hard for adopters.

## Recommendation

Option 1. Lau decided on 2026-12-10:

- We build connectors ourselves, as code, so we control the data flow.
- Any language that fits the system.
- Connectors are added per project.
- Draft connectors can be added to a project, with a warning. All connectors run against the sandbox.
- e-conomic stays a draft example. SAP (read access through a login) is a later target, #172.
- Each connector lists the hosts it may call. The Wizard only lets those through.

```text
integrations/
├── _templates/            # starter code per language, TypeScript first
└── <name>/
    ├── connector.yaml     # run, owner, status, hosts, secrets, tools by class
    ├── feature-map.md     # how the system works, with domain experts
    ├── src/               # the code, any language
    └── test/              # recorded answers, no live calls
```

- `connector.yaml` says how to start the connector (`run:`), its `status` (draft or reviewed), its `hosts`, secrets, and every tool sorted into read, write, irreversible or deny.
- The contract check starts the connector, asks for its tool list over MCP, and fails if the list and `connector.yaml` differ.
- The Wizard gate allows, asks or refuses each call by tool class, as today.
- The Wizard starts each connector behind a local proxy that only lets its hosts through.
- The Store tab in the Wizard shows each connector as a card, with search, filters (Draft, Reviewed, Added) and an Add to project button. Adds are logged in the event log.

Full write-up: https://claude.ai/artifact/3yiFnXuJU1rL6byhcjSuZq

## Zones and autonomy

Touches `integrations/`, `src/`, `wizard/` and `factory/`. No change needs more access than the zones allow. Connectors still run only against sandbox systems.

## Open questions

- [x] Language: any, with templates (TypeScript first).
- [x] Per project or whole repo: per project.
- [x] Draft connectors: allowed with a warning.
- [ ] SAP: S/4HANA (OData) or ECC (RFC/BAPI), and which sandbox. Parked in #172.
