# Connectors

A connector lets agents reach one of your systems, such as an accounting system or SAP. You build each connector yourself, as code in this repo, so your data goes straight from your machine to your system and never through a vendor.

Each connector is a small [MCP](https://modelcontextprotocol.io) server. For SharePoint, Power BI and Power Platform, see [Connect Microsoft tools](connect-microsoft.md). Claude Code, Copilot, Codex and Factory Wizard can all use it. You can write it in any language.

## What a connector looks like

```text
integrations/<name>/
├── connector.yaml   # how to run it, owner, status, hosts, secrets, tool classes
├── feature-map.md   # how the system works, written with the people who know it
├── src/             # the code
└── test/            # tests with recorded answers, no live calls
```

`connector.yaml`:

| Field         | What it says                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `run`         | The command and arguments that start the connector, from the repo root                                                   |
| `status`      | `draft` while you build it, `reviewed` once a person has checked the code and the tool classes                           |
| `environment` | `sandbox` or `test`. Production credentials never enter the factory                                                      |
| `hosts`       | The only hosts it may call. `*.example.com` matches any subdomain                                                        |
| `secrets`     | Names of the environment variables it needs, never the values                                                            |
| `tools`       | Every tool, sorted into `read`, `write`, `irreversible` or `deny`                                                        |
| `settings`    | Plain values the user fills in once, such as a tenant or instance name. The connector gets them as environment variables |
| `keys`        | What the user types in, such as a client secret. Kept encrypted on the PC, never in the repo                             |
| `check`       | A read tool that tests the connection, such as listing companies                                                         |
| `rotate_by`   | For a key no mint can shorten, the date by which it must be replaced                                                     |

`${NAME}` in `hosts` and `mint` is filled from `settings`, so one connector works for every company's own instance:

```yaml
settings:
  SN_INSTANCE: { label: Instance name, help: The part before .service-now.com }
hosts: ["${SN_INSTANCE}.service-now.com"]
```

A filled host must still be one plain host name. So a setting can never add a wildcard or a second host.

## Tool classes

| Class          | Meaning                                       | The agent may call it                  |
| -------------- | --------------------------------------------- | -------------------------------------- |
| `read`         | Reads data, changes nothing                   | Yes                                    |
| `write`        | Changes data that can be changed back         | After asking, against the sandbox only |
| `irreversible` | Cannot be undone, such as booking an invoice  | Only with your approval, every time    |
| `deny`         | Never for agents, such as raw API passthrough | No                                     |

## Make a connector

1. Run `npm run factory -- integrations new <name>`. This copies the TypeScript template to `integrations/<name>/`.
2. Fill in `connector.yaml`: description, owner, hosts and secrets.
3. Write the tools in `src/`, and list every one in a class.
4. Write `feature-map.md` with the people who know the system.
5. Run `npm run factory -- integrations verify <name>`. It starts the connector, asks for its tools, and fails if a tool is missing from `connector.yaml` or listed there but not offered.
6. Open a pull request. A reviewer checks the code and the classes, then sets `status: reviewed`.

For another language, copy the folder by hand and change `run`, for example to `uv run integrations/<name>/server.py`.

### Shared code for TypeScript connectors

`integrations/_lib/` holds what most connectors need, so each one stays small:

- `http.mts`: a GET-only JSON client that only calls the one host it was started for.
- `server.mts`: a read-only MCP server built from a table of tools, with input checks.
- `odata.mts`: paging inputs (`top`, `skip`, `filter`), id checks and page shapes for OData systems such as SAP and Business Central.
- `session.mts`: sign-in for systems that give a session cookie, such as SAP Business One.

### Tokens from a client ID and secret

Many systems sign in with OAuth client credentials. `factory token oauth` swaps a client ID and secret for a token. The token lives at most 60 minutes, and the connector never sees the secret. Its flags name environment variables, never values:

```yaml
settings:
  BC_TENANT: { label: Tenant ID }
keys:
  BC_CLIENT_ID: { label: Client ID }
  BC_CLIENT_SECRET: { label: Client secret }
secrets: [BC_TOKEN]
mint:
  BC_TOKEN: >-
    npm run --silent factory -- token oauth --url https://login.microsoftonline.com/${BC_TENANT}/oauth2/v2.0/token
    --client-id BC_CLIENT_ID --client-secret BC_CLIENT_SECRET --scope https://api.businesscentral.dynamics.com/.default
```

Add `--auth basic` when the system wants the client in a Basic header. Add `--grant password --username <VAR> --password <VAR>` for a password grant.

Some systems, such as NetSuite, want a signed token instead of a secret. Use `--key <VAR> --kid <VAR>` in place of `--client-secret`. The key is the private key of a certificate you gave the system. `--kid` is the ID the system gave that certificate. The default is `PS256`; add `--alg ES256` for an EC key. Add `--jwt-scope` for the scopes the system wants in the token.

### Sign in with the browser

Some systems, such as QuickBooks, only let an app in after a person approves it once in a browser. Add `signin` to `connector.yaml`:

```yaml
keys:
  QBO_CLIENT_ID: { label: Client ID }
  QBO_CLIENT_SECRET: { label: Client secret }
  QBO_REFRESH_TOKEN: { label: Refresh token, help: "Filled in by Sign in" }
signin:
  authorize: https://appcenter.intuit.com/connect/oauth2
  token: https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer
  scope: com.intuit.quickbooks.accounting
  client_id: QBO_CLIENT_ID
  client_secret: QBO_CLIENT_SECRET
  refresh: QBO_REFRESH_TOKEN
  port: 8973
  from_callback: { realmId: QBO_REALM_ID }
```

The Connect form then shows **Sign in with the browser**. The Wizard opens your browser and waits on `http://localhost:<port>/callback`, so add that address to the app at the vendor. It uses PKCE and checks the state. It saves the refresh token encrypted, and values named in `from_callback` as settings.

The mint then uses `factory token oauth --refresh <VAR>`. That swaps the refresh token for a short token and hands back the new refresh token, which the Wizard saves. Add `--grant refresh_token` when the system has no other way in.

## Add a connector to a project

In Factory Wizard, open **Store** in the projects column. It shows every connector as a card. You can search, and filter by Draft, Reviewed or Added. Open a card to see its hosts and what each tool may do, then click **Add to <project>**. Drafts can be added too, with a warning.

This writes `connectors:` in `factory/projects/<project>/project.yaml` and the tool policy in `factory/permissions.json`. From then on, the project's lead and every new thread start with the connector.

If the connector lists `settings` or `keys`, its card has a **Connect** form. Type in your instance name and your own keys for a test or sandbox account, then click **Save**. Settings are saved as plain text. Keys are encrypted with your computer's secure store, in the Wizard's own folder on this PC, never in the repo. A saved key shows as "saved"; type a new one to replace it. On a computer with no secure store, keys are not saved. Set them as environment variables instead. To remove all saved keys, delete `connector-keys.json` in the Wizard's folder.

Without the Wizard, `npm run factory -- integrations add <name>` adds the connector to `.mcp.json` for the whole repo.

For the test keys each built-in connector needs, see [Where to get your keys](connector-keys.md).

## Safety

- **Hosts:** the Wizard starts each connector behind a local proxy. It lets through only the hosts in `connector.yaml`, refuses everything else, and logs each refusal. Connectors use HTTPS only.
- **Gate:** every tool call goes through the Wizard gate. Read tools are allowed, write tools ask, irreversible tools always ask, and denied tools are refused. Write tools ask in auto zones too, and the card says the call changes data in a connected system.
- **Writes lock:** our built-in connectors keep their write tools off until you set `<NAME>_WRITES` to `on` in the Connect form. Do that only for a test or sandbox account.
- **Secrets:** a connector gets only the secrets it names. When the Wizard starts, it takes every secret a connector or deploy names out of its own environment, so agents never inherit them.
- **Short-lived tokens:** give a secret a `mint` command instead of keeping a long-lived secret. The Wizard runs it each time the connector starts. The command prints `{"value": "...", "expires_at": "<ISO time>"}` or just the token, like AWS `credential_process`. Tokens may live at most 60 minutes. A reviewed connector must mint every secret. A static key may instead have a `rotate_by` date that has not passed. `factory check connectors` fails otherwise.

  ```yaml
  secrets: [ECONOMIC_AGREEMENT_GRANT_TOKEN]
  mint:
    ECONOMIC_AGREEMENT_GRANT_TOKEN: vault read -field=token secret/economic-sandbox
  ```

  The command can call anything your company already uses: Vault, `az account get-access-token`, `aws sts assume-role`, or a GitHub App token script.

- **Contract check:** `integrations verify` catches tools that slipped in without a class.

## Event log

The Wizard logs `connector.added`, `connector.removed` and `connector.connected` (by a person, from the Store) and `connector.blocked` (by the host proxy). `connector.connected` names the settings and keys that were saved, never their values. See [Event log](wizard.md#event-log).
