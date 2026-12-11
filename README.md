<p align="center">
  <img src="brand/logo/twin-stacks.svg" width="144" height="144" alt="Agentic Software Factory logo: a pixel-art factory with two chimneys">
</p>

<h1 align="center">Agentic Software Factory</h1>

<p align="center">
  <a href="https://github.com/lauPhilip/au-btech-agentic-software-factory/actions/workflows/ci.yml"><img src="https://github.com/lauPhilip/au-btech-agentic-software-factory/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/lauPhilip/au-btech-agentic-software-factory"><img src="https://api.scorecard.dev/projects/github.com/lauPhilip/au-btech-agentic-software-factory/badge" alt="OpenSSF Scorecard"></a>
</p>

<p align="center">An open-source template for running coding agents safely in brownfield software organisations.<br>Part of a PhD study at AU BTech.</p>

## What this is

A template that companies copy into their existing repositories to run coding agents with clear rules, verification gates and human accountability. It composes existing open standards (AGENTS.md, Agent Skills, MCP, Spec Kit) rather than inventing a new framework.

Every change starts with a proposal, agents open draft pull requests only, and people approve the proposal and the merge.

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

See [docs/adoption-guide.md](docs/adoption-guide.md) for adopting it in an existing repository, [docs/wizard.md](docs/wizard.md) for Factory Wizard, the desktop app for running agents under the factory's rules, and [docs/install.md](docs/install.md) to install it on Windows.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Security issues go through [SECURITY.md](SECURITY.md), and decision rights are described in [GOVERNANCE.md](GOVERNANCE.md).

## License

[Apache-2.0](LICENSE). To cite this work, see [CITATION.cff](CITATION.cff).

## Brand

The visual identity, design tokens and icons live in [`brand/`](brand/README.md).
