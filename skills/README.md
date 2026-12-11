# Skills

Reusable procedures for agents, in the open [Agent Skills](https://agentskills.io/) format. An agent loads a skill when its description matches the task.

| Skill | Station | What it does |
| --- | --- | --- |
| [grill](grill/SKILL.md) | Before 2 | Tests an idea against `factory/intent.yaml`: go, reshape or kill |
| [propose](propose/SKILL.md) | 2, Propose | Researches reuse options and writes a proposal |
| [verify](verify/SKILL.md) | 5, Verify | Checks a change against its proposal with real evidence |
| [legacy-analysis](legacy-analysis/SKILL.md) | 3 and 4 in legacy zones | Characterisation tests and feature maps before changes |

Adopters add their own skills here. A skill is one folder with a `SKILL.md` that starts with `name` and `description` frontmatter. Keep each under 300 lines.

Each skill also carries a card under `metadata` in its frontmatter: `owner`, `version`, `status` (draft, active or retired) and `review_by`.
The owner looks at the skill again before that date. An `evals/evals.json` next to it lists test prompts and the behaviour we expect.

## Agent workflows

The Propose and Verify stations run as [GitHub Agentic Workflows](https://github.github.com/gh-aw/) in `.github/workflows/factory-*.md`. Each `.md` is compiled into the `.lock.yml` next to it, which is what GitHub runs. The lock files are committed, built with gh-aw v1.4.8 (`gh aw compile --action-mode action --action-tag <gh-aw-actions sha for v1.4.8>`). After you edit a `.md`, recompile and commit both files. The stations need the `ANTHROPIC_API_KEY` repository secret before they can run.
