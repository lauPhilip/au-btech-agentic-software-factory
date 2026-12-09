# Skills

Reusable procedures for agents, in the open [Agent Skills](https://agentskills.io/) format. An agent loads a skill when its description matches the task.

| Skill | Station | What it does |
| --- | --- | --- |
| [propose](propose/SKILL.md) | 2, Propose | Researches reuse options and writes a proposal |
| [verify](verify/SKILL.md) | 5, Verify | Checks a change against its proposal with real evidence |
| [legacy-analysis](legacy-analysis/SKILL.md) | 3 and 4 in legacy zones | Characterisation tests and feature maps before changes |

Adopters add their own skills here. A skill is one folder with a `SKILL.md` that starts with `name` and `description` frontmatter. Keep each under 300 lines.

## Agent workflows

The Propose and Verify stations run as [GitHub Agentic Workflows](https://github.github.com/gh-aw/) in `.github/workflows/factory-*.md`. They only run after compiling with `gh aw compile` and adding the engine's API key as a repository secret.
