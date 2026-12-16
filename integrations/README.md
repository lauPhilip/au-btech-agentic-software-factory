# Integrations

Each folder here is a connector module: one brownfield system the factory can reach. We build connectors ourselves, as small [MCP](https://modelcontextprotocol.io) servers that run on your own machine, so data goes straight to your system and never through a vendor. A connector can be in any language. MCP works with Claude Code, Copilot, Codex and other agents, so a module is written once.

## A module

```text
integrations/<name>/
├── connector.yaml   # how to run it, owner, status, hosts, secrets, tool classes
├── feature-map.md   # how the system behaves, written with its domain experts
├── src/             # the code, any language
└── test/            # tests with recorded answers, no live calls
```

In `connector.yaml`:

- `run`: the command and arguments that start the connector, from the repo root.
- `status`: `draft` while it is being built, `reviewed` once a person has checked the code and tool classes.
- `hosts`: the only hosts the connector may call, such as `restapi.e-conomic.com`. `*.example.com` matches any subdomain. Factory Wizard starts each connector behind a local proxy (`HTTPS_PROXY`) that refuses every other host and logs it as `connector.blocked`. Connectors talk HTTPS only.
- `secrets`: names of environment variables it needs. Never the values.
- `mint`: per secret, a command that prints a short-lived token. Needed for every secret once `status` is `reviewed`. See [Short-lived tokens](../docs/deliver.md#short-lived-tokens).

`economic/` is the worked example: our own read-only server in TypeScript, still a draft until a person reviews it. `signals/` is our own read-only connector for Prometheus Alertmanager; `factory signals pull` turns its alerts into issues.

`connector.yaml` must validate against `connector.schema.json`. `factory check connectors` runs in CI.

To check that the code and `connector.yaml` agree, run:

```bash
npm run factory -- integrations verify <name>
```

This starts the connector with its `run` command, asks for its tools over MCP, and fails if a tool is missing from `connector.yaml` or listed there but not offered. It only passes on the secrets the connector names.

## Tool classes

Every tool the server offers goes in exactly one class:

| Class | Meaning | Agent may call it |
| --- | --- | --- |
| `read` | Reads data, changes nothing | Yes |
| `write` | Changes data that can be changed back | After asking, against the sandbox only |
| `irreversible` | Cannot be undone, such as booking an invoice | Only with the connector owner's approval |
| `deny` | Never available to agents, such as raw API passthrough | No |

## Making a new connector

```bash
npm run factory -- integrations new <name>
```

This copies `_templates/typescript/` to `integrations/<name>/` and fills in the name, a tool prefix and a secret name. You get a small MCP server built on the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) with one read tool. Then:

1. Fill in `connector.yaml`: description, owner, hosts and secrets.
2. Write the tools in `src/`, and list every one under `read`, `write`, `irreversible` or `deny`.
3. Write `feature-map.md` with the people who know the system.
4. Run `npm run factory -- integrations verify <name>` until it passes.

A connector can be in any language. To turn your own scripts into tools with no server code, use the scripts template: `npm run factory -- integrations new <name> scripts`. See [Your own tools and tool jobs](../docs/tools.md).

Only TypeScript has a server template so far. For another language, copy the folder by hand and change `run`.

## Adding a module

```bash
npm run factory -- integrations add economic
```

This validates the module, adds its server to `.mcp.json`, and writes the tool policy to `factory/permissions.json`. Secrets are referenced by name only; set them in your environment or CI secrets, with sandbox credentials.

## Rules

- Production credentials never enter the factory. `environment` is `sandbox` or `test`.
- Pin every package version in `run`, and review the code before raising it.
- Widening a tool's class needs a decision record in `factory/decisions/` and the owner's approval.
