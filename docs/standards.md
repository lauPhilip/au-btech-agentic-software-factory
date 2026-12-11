# Standards

The factory writes well-known formats where it can, so other tools can read its output. The [Software Factory Foundation](https://softwarefactory.org/standards) is drafting standards for software factories. Its RFCs are still early drafts, so we use the mature format each RFC builds on and note the mapping here. When an RFC becomes final, we switch.

| Area | SFF RFC | What the factory writes | Status |
| --- | --- | --- | --- |
| Memory | SFF-RFC-0001, 0014 | Project `context.md`, legacy feature maps, review-by dates | in place (#496) |
| Factory metadata | SFF-RFC-0002 | `factory manifest`; event log (`factory/events.schema.json`), CSV and OCEL 2.0 export | in place (#492) |
| Issues | SFF-RFC-0003 (ARIF) | GitHub issue forms with done-when and depends-on | in place (#489) |
| Design | SFF-RFC-0004 | Tokens in W3C DTCG format, axe accessibility check | in place (#497, #498) |
| Decisions | SFF-RFC-0005 (MR-ADR) | MADR front matter in `factory/decisions/` | in place (#493, #494) |
| Test results | SFF-RFC-0006 (UTRE) | CTRF JSON per check run | in place (#491) |
| Agents | SFF-RFC-0007, 0021 | ACP agents in `factory/wizard.yaml`, MCP connectors in `integrations/` | in place |
| Review | SFF-RFC-0008 (SROS) | SARIF-compatible verify findings | in place (#487, #488) |
| Deploy | SFF-RFC-0009 | `factory/delivery.yaml`, a deploy record per deploy | in place (#499) |
| Improvement | SFF-RFC-0010 | `factory metrics`, autonomy advice | in place (#495) |

Where to find each output:

- `npm run factory -- manifest` writes `.factory/manifest.json` with a 0 to 10 score per area.
- `npm run factory -- check decisions` checks decision front matter; `factory decisions` writes `.factory/decisions.json`.
- Check runs write CTRF to `.factory/results/<commit>-<scope>.json`; verify findings write SARIF to `.factory/results/<commit>-verify.sarif.json`.
- Each deploy or roll back writes `.factory/deploys/<time>-<env>-<kind>-<sha>.json`.
- `npm run factory -- a11y <axe.json>` fails on serious or critical axe findings.

The full comparison is in [specs/sff-standards/proposal.md](../specs/sff-standards/proposal.md).
