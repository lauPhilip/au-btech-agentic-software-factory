# Connect Microsoft tools

How to let agents reach SharePoint, Power BI and Power Platform through a connector you build yourself. Read [Connectors](connectors.md) first; this page only adds what is special about Microsoft.

## Why build it yourself

Microsoft offers its own MCP servers, for example for [Dataverse](https://learn.microsoft.com/power-apps/maker/data-platform/data-platform-mcp) and [Power BI](https://learn.microsoft.com/power-bi/developer/mcp/mcp-servers-overview). They are useful to learn from. But a connector in `integrations/` lets you choose every tool, keep a host list, and review the code, so your company controls what data moves where.

## One app registration per connector

All three tools sign in through Microsoft Entra ID.

1. Ask IT for a test tenant or a sandbox environment. Production credentials never enter the factory.
2. Register an app in Entra ID for the connector. Give it the fewest rights that work, and only application rights you can explain to IT.
3. Put the tenant ID, client ID and secret (or better, a certificate) in environment variables. List their names under `secrets` in `connector.yaml`.
4. Name the system's owner as the connector's `owner`.

## SharePoint

- **API:** [Microsoft Graph](https://learn.microsoft.com/graph/api/resources/sharepoint), host `graph.microsoft.com`.
- **Rights:** `Sites.Selected`, then grant the app access to only the sites it needs. Avoid `Sites.Read.All`.
- **Typical tools:** `read`: list files, read a page, search a library. `write`: upload a draft document. `deny`: delete, change permissions.

## Power BI

- **API:** [Power BI REST API](https://learn.microsoft.com/rest/api/power-bi/), host `api.powerbi.com`. An admin must allow service principals in the tenant settings, then add the app to the workspaces it may see.
- **Typical tools:** `read`: list reports and datasets, read a dataset's tables, run a DAX query. `write`: refresh a dataset in a test workspace. `irreversible`: publish to a shared workspace. `deny`: workspace admin tasks.

## Power Platform

- **API:** [Dataverse Web API](https://learn.microsoft.com/power-apps/developer/data-platform/webapi/overview), host `<org>.crm4.dynamics.com` (the region part varies).
- **Rights:** add the app as an application user in a sandbox environment, with a custom security role that only covers the tables it needs.
- **Typical tools:** `read`: query rows, read table and flow definitions. `write`: create or update rows in the sandbox. `irreversible`: turn on a flow that sends mail or posts to other systems. `deny`: delete tables, change security roles.

## Before you add it to a project

- Write `feature-map.md` with the domain expert: which sites, reports or tables matter, and what must not change.
- Run `npm run factory -- integrations verify <name>`.
- Open a pull request. The factory owner and the system owner review the code and the tool classes.
