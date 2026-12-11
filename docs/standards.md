# Standards

The factory writes well-known formats where it can, so other tools can read its output. The [Software Factory Foundation](https://softwarefactory.org/standards) is drafting standards for software factories. Its RFCs are still early drafts, so we use the mature format each RFC builds on and note the mapping here. When an RFC becomes final, we switch.

| Area | SFF RFC | What the factory writes | Status |
| --- | --- | --- | --- |
| Memory | SFF-RFC-0001, 0014 | Project `context.md`, legacy feature maps, review-by dates | planned (#496) |
| Factory metadata | SFF-RFC-0002 | `factory manifest`; event log (`factory/events.schema.json`), CSV and OCEL 2.0 export | planned (#492) |
| Issues | SFF-RFC-0003 (ARIF) | GitHub issue forms with done-when and depends-on | planned (#489) |
| Design | SFF-RFC-0004 | Tokens in W3C DTCG format, axe accessibility check | planned (#497, #498) |
| Decisions | SFF-RFC-0005 (MR-ADR) | MADR front matter in `factory/decisions/` | planned (#493, #494) |
| Test results | SFF-RFC-0006 (UTRE) | CTRF JSON per check run | planned (#491) |
| Agents | SFF-RFC-0007, 0021 | ACP agents in `factory/wizard.yaml`, MCP connectors in `integrations/` | in place |
| Review | SFF-RFC-0008 (SROS) | SARIF-compatible verify findings | planned (#487, #488) |
| Deploy | SFF-RFC-0009 | `factory/delivery.yaml`, a deploy record per deploy | planned (#499) |
| Improvement | SFF-RFC-0010 | `factory metrics`, autonomy advice | planned (#495) |

The full comparison is in [specs/sff-standards/proposal.md](../specs/sff-standards/proposal.md).
