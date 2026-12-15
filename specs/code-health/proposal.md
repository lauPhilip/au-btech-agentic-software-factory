# Proposal: Code health guardrails (phases K and L)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved (recommendation); defaults below are open for review in this PR

## Problem

Agents add code well and remove it badly. A change can pass every check and still leave an unused export, a second copy of an existing helper, or a package nobody imports. Nothing in the template finds these today, and an old repo has too many findings to switch such a check on.

Source: Dan Saattrup Smart, "Agent Guardrails for Software Factories" (2026-12-14). Comparison: https://claude.ai/artifact/Ha4Sm6YCCbPR1EDvZpBNZX. Tracking issues #785 (phase K) and #786 (phase L).

Numbers from our own code at main 72086d6:

- Knip: 47 exports only their own file uses, and 18 such types.
- Knip `--production`: 86 exports only tests use.
- 11 false alarms before setup: 9 script entry files, and 2 packages loaded by path.
- jscpd: 0.17% exact copies. Near-duplicates are not measured yet.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Knip | https://knip.dev | Unused files, exports and packages for JS and TS | ISC |
| Vulture | https://github.com/jendrikseipp/vulture | Unused Python code | MIT |
| .NET analyzers IDE0051, IDE0052 | https://learn.microsoft.com/dotnet/fundamentals/code-analysis/style-rules/ide0051 | Unused private members in C# | MIT |
| jscpd | https://github.com/kucherenko/jscpd | Exact copies, no model needed | MIT |
| Slopo, slopo-pre-commit | https://slopo.dev | Near-duplicates with embeddings, for companies with a model server | AGPL-3.0 (run as a separate tool only) |
| rulecast | https://github.com/syv-ai/rulecast | Rule format: files, detector, message, doc section | MIT (not run: no Windows) |
| ast-grep | https://ast-grep.github.io | Structural detector | MIT |
| Our own modules | `src/checks/`, `wizard/server/checks.ts`, `verify.ts`, `findings.ts` | Check framework, check runner, Verify station, SARIF findings | Apache-2.0 |

## Domain examples

None.

## Options

1. **Mature tools as check entries, plus a ratchet and an exceptions file (recommended):** small code in `src/checks/`, no new service.
2. **Adopt rulecast and Slopo as they are:** less code, but rulecast does not run on Windows and Slopo needs a model server most PCs lack.
3. **Do nothing:** dead code and copies grow with every agent change.

## Recommendation

Option 1, in two phases. Start with the ratchet, since no check can be switched on in a legacy repo without it.

### Phase K: less code (#785)

1. **Dead-code check per stack.** Knip for JS and TS, Vulture for Python, IDE0051 and IDE0052 for C#. Each is one entry under `checks:`. `factory init` keeps the one that fits.
2. **Ratchet.** `factory health baseline` saves today's findings to `factory/health/baseline.json`. New findings fail; old ones show as a cleanup list that may only shrink.
3. **Exceptions file.** `factory/health/exceptions.yaml` names one finding per entry, with a reason, evidence, an owner and a `review_by` date. Wildcards are refused.
4. **Our own code.** `knip.json` with our entry files, then the cleanup.
5. **Slow checks before a PR only.** `stage: pr` on a check entry.

### Phase L: no second copies, own rules (#786)

6. **Near-duplicate hunt by the chosen agent.** No local model (Lau, 2026-12-15). Before a PR, the factory lists new and changed functions. Verify searches for the same logic under other names, within a token budget.
7. **Decisions on findings.** Verify records reuse, merge or keep apart, with evidence, as a SARIF finding. Keep apart adds an exceptions entry.
8. **Project rules in YAML.** `factory/conventions.yaml` with regex, path and ast-grep detectors. The finding shows the `rules/*.md` section it cites.
9. **Formatter and promise rules.** Prettier on changed files only. typescript-eslint `no-floating-promises` and `no-misused-promises`.

### Link with issue triggers

The issue triggers work (`specs/issue-triggers`) owns the review loop: reviewer agents, at most 3 review rounds, then a person. When a review finding repeats, it is logged so `factory lessons` finds it. That loop then drafts a `factory/conventions.yaml` entry or an ESLint rule as a draft PR in the governance zone. A person approves it; nothing is applied by itself. It builds on #796 and #797.

### Defaults

- New findings block; old findings are a list that may only shrink.
- Code used only by tests is reported, not blocked.
- The duplicate hunt is model judgement: a Verify finding with a budget, never a hard block.
- No self-merge in auto mode. People still merge.
- Slopo stays an opt-in recipe for companies with a model server, local embeddings only.

## Zones and autonomy

`tooling` (auto) for `src/` and `wizard/`. `governance` (manual) for `factory/health/` and `factory/conventions.yaml`, since an exception or a new rule changes what the factory may let through.

## Open questions

- [ ] Should the exceptions file live in `governance` (manual) or next to the code it covers?
- [ ] Is a 20 000 token budget per duplicate hunt a good start?
