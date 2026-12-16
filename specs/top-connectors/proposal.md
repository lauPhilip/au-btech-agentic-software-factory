# Proposal: Top 10 business connectors, with your own keys

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** built. All nine new connectors are drafts until a person reviews each one.

## Problem

Companies want agents to read the systems they already run, such as SAP or Business Central. We have one connector (e-conomic, a draft), and a user can only give it keys by setting environment variables by hand. Issue #912, tracking issue #911. Full write-up: https://claude.ai/artifact/Lo4dezWarQnBHXbztweLtz

## Fit with intent

- **Verdict:** fits. Goal "Safe agent work in old code": agents in brownfield firms need read access to the systems of record. Bet "Local-first factory": data goes straight from the PC to the company's system.
- **Says no to:** hosted connector services (Merge, Apideck, Chift), since data would pass through their cloud and they cost money.
- **Cheapest test:** Business Central and Salesforce read tools against free test systems.

## Kill criteria

If by 2027-03-01 no adopter has connected one of the ten to a test system, stop at the ones built and do not start a second round.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Our connector store | `docs/connectors.md` | Folder, `connector.yaml`, host proxy, gate, mint | Apache-2.0 |
| MCP TypeScript SDK | https://github.com/modelcontextprotocol/typescript-sdk | Server for every connector | MIT |
| Electron safeStorage | https://www.electronjs.org/docs/latest/api/safe-storage | Encrypted keys, as for agent keys today | MIT |
| OAuth 2.0 client credentials | RFC 6749 section 4.4 | Sign-in for Business Central, Graph, Salesforce, ServiceNow | |
| AWS credential_process | https://docs.aws.amazon.com/cli/v1/userguide/cli-configure-sourcing-external.html | Shape of our mint output | |

## Domain examples

None. Connectors are read only in this round.

## Options

1. **Our own read-only connectors plus a Connect dialog (chosen):** one folder per system with a shared helper for the four sign-in patterns. Keys typed in the Wizard, encrypted on the PC. Medium cost, low risk.
2. **A unified API vendor:** one integration, many systems. Rejected: data flows through a third party and it costs money.
3. **Do nothing:** adopters write each connector and set environment variables by hand.

## Recommendation

Option 1. The ten, in build order: Business Central, Salesforce, HubSpot, ServiceNow, Jira and Confluence, SAP S/4HANA, SharePoint, Dinero, SAP Business One. e-conomic already exists.

First three changes make every connector easier:

1. `connector.yaml` gets `settings` (plain values), `keys` (what the user types in), `check` (a read tool that tests the connection), `rotate_by` for static keys, and `${NAME}` placeholders in `hosts` and `mint`.
2. The Store gets a Connect dialog. Settings and keys are saved on the PC, keys encrypted. Test connection runs the `check` tool.
3. `integrations/_lib/` holds the sign-in helpers and a read-only MCP server built from a tool table. `factory token oauth` mints tokens that live at most 60 minutes.

## Zones and autonomy

`integrations` (manual), `wizard` and `checks`. Nothing needs more access than the zones allow. Tests use recorded answers and never call a real system.

## Open questions

Answered with the recommended options (Lau, 2026-12-15, "work over the night"):

- [x] Keep the Danish weight (Dinero, SAP Business One): yes.
- [x] Old SAP without Gateway (RFC): left out.
- [x] Static keys may be `reviewed` with a `rotate_by` date: yes.
- [x] Keys live on the PC, one set per connector: yes.
- [x] Read only in round one: yes.
- [x] SharePoint against a test site with `Sites.Selected`: yes.
