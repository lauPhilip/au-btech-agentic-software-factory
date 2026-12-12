# Stations

Work moves through seven stations. Agents run four of them; people decide at the other three.

| # | Station | Who | Output | Gate to the next station |
| --- | --- | --- | --- | --- |
| 1 | Classify | Agent | Labels: type, size, zones touched | Item is actionable |
| 2 | Propose | Agent | `specs/<change>/proposal.md` | A person approves the proposal |
| 3 | Specify and plan | Agent | `spec.md`, `plan.md`, `tasks.md` next to the proposal | Plan stays within the proposal |
| 4 | Implement | Agent | Commits on a branch | Agent's own checks pass |
| 5 | Verify | CI and an independent verifier | Check results, screenshots for UI changes, evidence on the PR | All gates for the zones pass |
| 6 | Review and merge | Developer and zone owner | Merged PR | Human approval |
| 7 | Deliver | A person, with the company's own deploy commands | Deployed commit, smoke check, rollback if needed | Smoke check passes |

A failed check at station 5 sends the work back to station 4. A failed smoke check at station 7 rolls back; see [Deliver and follow up](../docs/deliver.md).

In Factory Wizard, Classify runs from the lead chat: **Classify new issues** has the lead judge each open issue with no verdict yet, and the Wizard adds the labels (`factory` for ready, `needs-info`, `out-of-scope`, plus type and size from `classify.labels` in `factory/wizard.yaml`). Ready issues are the ones Propose may start on.

## Design sources

- Stations and the rule that the reviewer never sees the implementer's reasoning come from Vercel's [eve software factory template](https://github.com/vercel-labs/eve-software-factory-template).
- Specify, plan and tasks follow [GitHub Spec Kit](https://github.github.com/spec-kit/).
- The verify station follows Lauren Tan's seven verification layers: as much as possible is checked by deterministic tools, and agent judgement comes last.

## Autonomy

The mode in `factory/autonomy.yaml` decides how far an agent may go in a zone without stopping. In a manual zone the agent asks before each edit and command. In an auto zone it runs stations 3 to 5 on its own. It still asks on sensitive things and stops for the merge. Proposal approval and merge are human decisions in every mode.

The night shift runs stations 4 and 5 unattended for ready issues whose zones are all auto. See `night_shift` in [docs/wizard.md](../docs/wizard.md#night-shift). It denies every permission question and stops before the pull request.
