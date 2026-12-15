# SharePoint feature map

What an agent needs to know before working with SharePoint. The system owner owns this file; agents add what they learn.

## What it is

SharePoint holds a company's documents, lists and intranet pages. This connector is our own MCP server in `src/`. It reads one site through Microsoft Graph at `graph.microsoft.com` and sends only GET requests. See also [Connect Microsoft tools](../../docs/connect-microsoft.md).

## Access

1. Use a test site in your tenant. The free Microsoft 365 developer tenant is now limited, so a test site is the simple way.
2. In the Entra admin center, register an app. Add the Microsoft Graph application permission `Sites.Selected` and grant admin consent. Never `Sites.Read.All`.
3. An admin grants the app read access to the one test site. Use Graph `POST /sites/{id}/permissions` with role `read`, or PnP PowerShell `Grant-PnPAzureADAppSitePermission`.
4. In the Wizard Store, open this card's Connect form. Fill in the tenant ID, the site (such as `contoso.sharepoint.com:/sites/factory-test`), the client ID and a client secret.

The Wizard mints a token of at most 60 minutes with `factory token oauth` each time the connector starts. The connector never sees the secret.

## Tools now

All read, all on the one site.

| Tool | Graph API |
| --- | --- |
| `sharepoint_get_site` | `GET /sites/{host}:{path}` |
| `sharepoint_list_lists`, `sharepoint_list_items` | `/lists`, `/lists/{id}/items?expand=fields` |
| `sharepoint_list_drives`, `sharepoint_list_files` | `/drives`, `/drives/{id}/root/children` or `/items/{id}/children` |
| `sharepoint_list_pages`, `sharepoint_get_page` | `/pages`, `/pages/{id}/microsoft.graph.sitePage?$expand=canvasLayout` |

List items and pages hold text people wrote, so they are tagged as outside content. File contents are not read yet: Graph sends them from another host, which the host list does not open.

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Read a file's text | read | Needs the tenant's download host in `hosts` |
| Upload a draft document | write | Can be deleted, test site only |
| Publish a page | irreversible | Readers see it at once |
| Delete a file, or change permissions | deny | Not for agents |

## Things to know

- Test answers in `test/answers.json` are shaped from Microsoft's Graph docs, not recorded from a live tenant.
