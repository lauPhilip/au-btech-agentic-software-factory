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

## Start in three steps

![Factory Wizard: projects on the left, the lead chat in the middle, and a thread asking for an OK on the right](docs/images/factory-wizard.png)

You need Node 22+ and git.

1. Get the code:

   ```bash
   git clone https://github.com/lauPhilip/au-btech-agentic-software-factory
   cd au-btech-agentic-software-factory
   ```

2. Install it:

   ```bash
   npm install
   ```

3. Open Factory Wizard on your repository, then pick and sign in to an agent in the Project tab and ask the lead for a task:

   ```bash
   npm run wizard -- --repo /path/to/your/repo
   ```

To copy the template into a new repository, use [uv](https://docs.astral.sh/uv/): `uvx copier copy --vcs-ref HEAD gh:lauPhilip/au-btech-agentic-software-factory ./my-factory`. To run the tests and checks: `npm test` and `npm run factory -- check all main..HEAD`.

Read more:

- [Adoption guide](docs/adoption-guide.md): use it in a repo you already have.
- [Factory Wizard](docs/wizard.md): the desktop app that runs agents under the rules.
- [Install](docs/install.md): set it up on Windows.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Security issues go through [SECURITY.md](SECURITY.md), and decision rights are described in [GOVERNANCE.md](GOVERNANCE.md).

## License

[Apache-2.0](LICENSE). To cite this work, see [CITATION.cff](CITATION.cff).

## Brand

The visual identity, design tokens and icons live in [`brand/`](brand/README.md).
