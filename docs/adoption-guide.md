# Adoption guide

How a company starts using the Agentic Software Factory in an existing repository. The path is deliberately slow: start with agents that stop after every step, and widen their autonomy only on evidence.

## 1. Copy the template

```bash
uvx copier copy gh:lauPhilip/au-btech-agentic-software-factory path/to/your-repo
```

Run it from a folder you can write to; the target path is relative to where you are. This runs Copier through [uv](https://docs.astral.sh/uv/) without installing it. Copier asks for your organisation, the accountable owner and a starting autonomy level, then copies the factory files into your repository. Later, `uvx copier update` pulls new template versions and shows you the differences.

## 2. Map your zones

Edit `factory/autonomy.yaml`. For each part of the codebase, set paths, an owner, a level and its gates. Mark legacy zones with `legacy: true`. A typical start:

| Zone | Level | Why |
| --- | --- | --- |
| Documentation and tests | 2 to 3 | Low risk, easy to review |
| Core services | 1 to 2 | Agents propose and implement, people check every step |
| Legacy systems | 1 | Knowledge sits with domain experts |
| Governance and connectors | 1 | Changes here widen what agents can do |

Set `CODEOWNERS` so each zone's owner approves its changes.

## 3. Write your rules

Adapt `AGENTS.md` and `rules/` to your conventions. For every rule, name the check that enforces it. A rule without a check is a candidate for one.

## 4. Add connectors

For each system agents need to reach, add a module in `integrations/` with sandbox credentials and run `npm run factory -- integrations add <name>`. Classify every tool as read, write, irreversible or deny, together with the system's domain expert.

## 5. Turn on the stations

The compiled workflows (`.github/workflows/factory-*.lock.yml`) ship with the template. Add `ANTHROPIC_API_KEY` as a repository secret and label a first issue `factory`. If you change a station's `.md`, install the [gh-aw extension](https://github.github.com/gh-aw/) and run `gh aw compile` again. Review the proposal it opens.

## 6. Measure and widen

Track the metrics in `docs/metrics.md`. When a zone meets the threshold in your decision records, widen it by one level and record the decision in `factory/decisions/`.
