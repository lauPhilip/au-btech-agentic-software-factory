# Adoption guide

How a company starts using the Agentic Software Factory in an existing repository. To try it on one machine first, follow [Getting started on Windows](getting-started-windows.md). The path is deliberately slow: start with agents that stop after every step, and widen their autonomy only on evidence.

## 1. Copy the template

```bash
uvx copier copy gh:lauPhilip/au-btech-agentic-software-factory path/to/your-repo
```

Run it from a folder you can write to; the target path is relative to where you are. This runs Copier through [uv](https://docs.astral.sh/uv/) without installing it. Copier asks for your organisation, the accountable owner and a starting autonomy mode. Then it copies the factory files into your repository. Later, `uvx copier update` pulls new template versions and shows you the differences.

Copier copies only the factory's rules, settings and docs. Install the CLI as a dev dependency with the line Copier prints (`npm install --save-dev github:lauPhilip/au-btech-agentic-software-factory#<commit>`) and add the script with `npm pkg set scripts.factory=factory`. Then run `npm run factory -- init`. It puts your owner in `.github/CODEOWNERS` and on every zone in `factory/autonomy.yaml`, and sets `default_mode` to your starting mode.

## 2. Map your zones

Edit `factory/autonomy.yaml`. For each part of the codebase, set paths, an owner, a mode and its gates. Mark legacy zones with `legacy: true`. A typical start:

| Zone | Mode | Why |
| --- | --- | --- |
| Documentation and tests | auto | Low risk, easy to review |
| Core services | manual | People approve each edit until the zone earns trust |
| Legacy systems | manual | Knowledge sits with domain experts |
| Governance and connectors | manual | Changes here widen what agents can do |

In manual, a person approves each edit and command. In auto, the agent goes ahead. It still asks on sensitive things, like `git push` or a file in a manual zone. Set `closed: true` on a zone agents must never touch.

`factory init` gave every zone and `CODEOWNERS` line the same owner. Split them up so each zone's owner approves its changes.

## 3. Write your rules

Adapt `AGENTS.md` and `rules/` to your conventions. For every rule, name the check that enforces it. A rule without a check is a candidate for one.

## 4. Add connectors

For each system agents need to reach, add a module in `integrations/` with sandbox credentials and run `npm run factory -- integrations add <name>`. Classify every tool as read, write, irreversible or deny, together with the system's domain expert.

## 5. Run agents

People run agents from [Factory Wizard](wizard.md) on their own machines, where the checks run too. To also let agents pick up GitHub issues on their own, add your engine's API key (`ANTHROPIC_API_KEY`) as a repository secret and label an issue `factory`. The compiled workflows (`.github/workflows/factory-*.lock.yml`) ship with the template. If you change a station's `.md`, install the [gh-aw extension](https://github.github.com/gh-aw/) and run `gh aw compile` again. This is optional.

## 6. Measure and widen

Track the metrics in `docs/metrics.md`. When a zone meets the threshold in your decision records, switch it to auto and record the decision in `factory/decisions/`.

## 7. Add more repos

A project in Factory Wizard can span several repos, like a web app, an API and a billing system. Copy the factory into each repo that agents may change (step 1). Each team then keeps its own zones, rules and checks. List the repos in the project's `project.yaml`, each with a short `about:` line. Then link or clone each one in the Wizard's Project page. A repo without the factory stays read only: the lead can read it to plan, but no thread changes it. See [Several repos](wizard/projects.md#several-repos-p16).

When one change spans repos, the parts must merge in order. Copier adds a `depends-on` workflow that stays red while a pull request named in a `Depends-On:` line is not merged. Make it a required check in each repo: Settings, Rules, add a branch rule for `main`, Require status checks, and pick `depends-on`. Then GitHub refuses a merge in the wrong order. Private repos need a `DEPENDS_ON_TOKEN` secret: a fine-grained token that can read their pull requests. See [Merge order across repos](merge-order.md).

## Rollout plan

Start small, with one team and one zone, and grow on evidence. The weeks are a guide; move on when the exit test is met, not when the calendar says so.

| Phase | When | What you do | Move on when |
| --- | --- | --- | --- |
| 0. Prepare | Week 0 | Pick a pilot team of 2 to 5 people and one low-risk zone, such as docs or tests. Name the factory owner, zone owners and a domain expert. Fill in the [decision rights](decision-rights.md) and the [people and law](people-and-law.md) checklist. Record the baseline: `factory metrics --before <start date>` and the job-satisfaction survey. Agree which agent and model provider you may use | People and access are in place, the checklist is signed, the baseline is saved |
| 1. Pilot | Weeks 1 to 2 | Copy the template on a branch. Write `factory/intent.yaml`. Everyone follows [Getting started](getting-started-windows.md). Run small tasks in manual mode in the pilot zone | 10 agent PRs merged, no revert, and the team knows the steps |
| 2. Real work | Weeks 3 to 6 | Add one core zone in manual mode. Turn repeated review comments into rules and checks. The domain expert writes the first `domain/` topic. Track the metrics | Lead time and revert rate are no worse than the baseline for 2 weeks |
| 3. Widen | Week 7 on | Switch a zone to auto when it meets the bar in [decision 0005](../factory/decisions/0005-two-autonomy-modes.md), with a new decision record | Each zone has the mode its evidence supports |
| 4. Connect | When needed | Add connectors to other systems, in a sandbox first, with the domain expert. See [Connectors](connectors.md) | Each connector has an owner and classified tools |
| 5. Spread | When phase 3 works | Run the job-satisfaction survey again and compare with the baseline. Add the next team. Each team maps its own zones and starts in manual | The survey is no worse, and the next team has its own decision rights |

Stop and look again if the revert rate goes up. Do the same if reviews turn into rubber stamps, or people work around the rules. Switch a zone back to manual the same way: with a decision record.

[Roles](roles.md) says who decides at each step, and [Decision rights](decision-rights.md) is the sheet to fill in. For managers and domain experts there is a [one-page overview](for-business.md).
