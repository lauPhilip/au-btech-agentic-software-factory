# People and law

A checklist for before the pilot starts. It is not legal advice: ask your own legal, HR and security people, and keep their answers in a
decision record. Most items take a meeting, not a project.

## People

- [ ] **Works council or cooperation committee.** Tell them early, before tools are chosen. In Denmark, the cooperation committee
  (samarbejdsudvalg or MED) is told about new technology that changes the work. In Germany, tools that can monitor employees need the
  works council's agreement (BetrVG section 87). The Wizard's event log records who did what; agree how it may be used.
- [ ] **Job-satisfaction baseline.** Run a short anonymous survey before the pilot and again at its end: how meaningful the work feels,
  how much time goes to review, how much control people feel they have. Keep the questions the same both times.
- [ ] **No one is measured as a person.** Agree in writing that factory metrics describe the process, not individuals. The research
  export uses participant codes, never names (see [Research use](research.md)).
- [ ] **Training.** Everyone who runs agents follows [Getting started](getting-started-windows.md) and reads [Roles](roles.md) before the pilot.
- [ ] **A way to say no.** People can stop an agent, kill an idea and switch a zone back to manual without asking permission first.

## Law (EU)

- [ ] **AI Act, article 4 (AI literacy).** Since 2 February 2025, companies that use AI systems must make sure their staff have enough
  AI literacy for how they use them. Keep a short record of the training above and who took it.
- [ ] **GDPR.** List what personal data agents may see: code comments, issues, test data, connector data. Have a data processing agreement
  with the model provider, or use a local model for zones with personal data (`local_only: true` in `factory/autonomy.yaml`). Decide if
  you need a data protection impact assessment. Keep the event log local unless people opt in to the research export.
- [ ] **NIS2.** If your company is an essential or important entity, the model provider and every connector are part of your supply
  chain. Record them, check their security terms, and add "an agent did something it should not" to your incident process. The Stop all
  switch and `factory/STOP` are part of that response.
- [ ] **Contracts and licences.** Check that the model provider's terms allow your use, who owns the output, and that agents do not copy
  code with an incompatible licence into your repository.

## Security

- [ ] Connectors run against a sandbox first, with short-lived tokens (see [Connectors](connectors.md)).
- [ ] No project combines private data, untrusted content and a way to send data out without a decision record (`allow_trio`).
- [ ] Agents never get production credentials; deploys go through `factory deliver` with a person's approval.

Record the answers in one decision record, "Pilot approved", that links this checklist. See [Decision rights](decision-rights.md) for who signs it.
