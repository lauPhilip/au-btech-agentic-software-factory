# Integrations

Each folder here is a connector module: one brownfield system the factory can reach, built on an existing [MCP](https://modelcontextprotocol.io) server. MCP servers work with Claude Code, Copilot, Codex and other agents, so a module is written once.

## A module

```text
integrations/<name>/
├── connector.yaml   # server package and pinned version, owner, secrets, tool classes
└── feature-map.md   # how the system behaves, written with its domain experts
```

`connector.yaml` must validate against `connector.schema.json`. `factory check connectors` runs in CI.

## Tool classes

Every tool the server offers goes in exactly one class:

| Class | Meaning | Agent may call it |
| --- | --- | --- |
| `read` | Reads data, changes nothing | Yes |
| `write` | Changes data that can be changed back | After asking, against the sandbox only |
| `irreversible` | Cannot be undone, such as booking an invoice | Only with the connector owner's approval |
| `deny` | Never available to agents, such as raw API passthrough | No |

## Adding a module

```bash
npm run factory -- integrations add economic
```

This validates the module, adds its server to `.mcp.json`, and writes the tool policy to `factory/permissions.json`. Secrets are referenced by name only; set them in your environment or CI secrets, with sandbox credentials.

## Rules

- Production credentials never enter the factory. `environment` is `sandbox` or `test`.
- Pin the server version, and review the server's code before raising it.
- Widening a tool's class needs a decision record in `factory/decisions/` and the owner's approval.
