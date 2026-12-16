<p align="center">
  <img src="brand/logo/twin-stacks.svg" width="144" height="144" alt="Agentic Software Factory logo: a pixel-art factory with two chimneys">
</p>

<h1 align="center">Agentic Software Factory</h1>

<p align="center">
  <a href="https://github.com/lauPhilip/au-btech-agentic-software-factory/actions/workflows/ci.yml"><img src="https://github.com/lauPhilip/au-btech-agentic-software-factory/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/lauPhilip/au-btech-agentic-software-factory"><img src="https://api.scorecard.dev/projects/github.com/lauPhilip/au-btech-agentic-software-factory/badge" alt="OpenSSF Scorecard"></a>
</p>

<p align="center">An open-source template for running coding agents safely in brownfield software organisations.<br>Part of a PhD study at the Department of Business Development and Technology, Aarhus University.</p>

## What this is

A template you copy into your own repos. It lets coding agents work there with clear rules, checks and a person in charge. It is built from open standards (AGENTS.md, Agent Skills, MCP, Spec Kit), not a new framework.

Every change starts with a plan. Agents open draft pull requests only. People OK the plan and the merge.

## Start

![Factory Wizard demo. You ask the lead for a change, OK the thread and its test run, then run checks and Verify](docs/images/wizard-demo.gif)

1. **Add the factory to your repo.** With [uv](https://docs.astral.sh/uv/), Node 22+ and git, run `uvx copier copy --vcs-ref HEAD gh:lauPhilip/au-btech-agentic-software-factory .` in your repo. Then follow what it prints.
2. **Install Factory Wizard.** Get the Windows setup file from the [latest release](https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/latest).
3. **Open your repo in the Wizard.** Then follow **Get started** on its Desktop. It helps you make a project, sign in to an agent, and ask the lead for a first task.

The [Windows guide](docs/getting-started-windows.md) walks through all of it in about an hour.

To work on the template itself: `git clone`, `npm install`, then `npm test` and `npm run wizard -- --repo .`.

Read more:

- [Adoption guide](docs/adoption-guide.md): use it in a repo you already have.
- [Factory Wizard](docs/wizard.md): the desktop app that runs agents under the rules.
- [Install](docs/install.md): set it up on Windows, Mac or Linux.
- [Code signing policy](docs/code-signing.md): how builds are signed, and what the Wizard sends over the network.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Security issues go through [SECURITY.md](SECURITY.md), and decision rights are described in [GOVERNANCE.md](GOVERNANCE.md).

## License

[Apache-2.0](LICENSE). To cite this work, see [CITATION.cff](CITATION.cff).

## Brand

The visual identity, design tokens and icons live in [`brand/`](brand/README.md).
