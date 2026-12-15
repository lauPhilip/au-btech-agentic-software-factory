# Code signing policy

This page says how Factory Wizard builds are signed and what the Wizard sends over the network. The plan is in [the signing proposal](../specs/signing/proposal.md).

## How builds are signed

- **Microsoft Store:** the Store version is signed by Microsoft when it is published.
- **Setup .exe on GitHub:** not signed yet, so Windows may warn about it. We have applied for free code signing for open source projects from [SignPath.io](https://about.signpath.io), with a certificate by [SignPath Foundation](https://signpath.org). Until then, check the file against `SHA256SUMS.txt` on the release page.

Only files built by the Release workflow in this repository, from its own source, are signed. Nothing built on a person's own computer is signed.

## Who does what

| Role | Who |
| --- | --- |
| Committers and reviewers | [Members of this repository](https://github.com/lauPhilip/au-btech-agentic-software-factory/graphs/contributors). Every pull request is reviewed before it is merged. |
| Approvers (sign each release) | [@lauPhilip](https://github.com/lauPhilip) |

Everyone in these roles uses two-factor sign-in on GitHub and SignPath.

## Privacy

Factory Wizard sends nothing to us. It talks to other systems only in these cases:

- **Update check:** once a day it asks GitHub if a new version is out. It sends no data about you or your work. Turn it off on the Settings page, or for a whole company with `FACTORY_WIZARD_UPDATES=off`. The Store version does not check, because the Store updates it.
- **Agents and connectors you set up:** an agent sends your prompts and code to the model provider you picked. That provider's terms apply. Connectors reach only the systems you add. See [Choose an agent](agents.md) and [Connectors](connectors.md).
- **GitHub:** when you ask it to open a pull request or read issues, it uses your own GitHub sign-in.

The event log stays on your computer. Research export is opt-in and never sent by the factory; see [Research use](research.md).

## Uninstall

Uninstall from Windows Settings, Apps. The Store version uninstalls the same way.
