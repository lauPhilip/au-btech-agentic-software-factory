# Stations

Work moves through seven stations. Agents run four of them; people decide at the other three.

| # | Station | Who | Output | Gate to the next station |
| --- | --- | --- | --- | --- |
| 1 | Classify | Agent | Labels: type, size, zones touched | Item is actionable |
| 2 | Propose | Agent | `specs/<change>/proposal.md` | A person approves the proposal |
| 3 | Specify and plan | Agent | `spec.md`, `plan.md`, `tasks.md` next to the proposal | Plan stays within the proposal |
| 4 | Implement | Agent | Commits on a branch | Agent's own checks pass |
| 5 | Verify | CI and an independent verifier | Check results and evidence on the PR | All gates for the zones pass |
| 6 | Review and merge | Developer and zone owner | Merged PR | Human approval |
| 7 | Deliver | A person, with the company's own commands | Deployed commit, smoke check, rollback if needed | A person presses Deploy |

A failed check at station 5 sends the work back to station 4.

Station 7 runs the deploy, smoke and rollback commands in `factory/delivery.yaml`, from the Deliver tab in Factory Wizard or `factory deliver <env>`. Only commits on `main` are deployed. A failed smoke check rolls back without asking only when the environment says `on_smoke_fail: auto` and every zone the change touched is level 3 or higher.

## Design sources

- Stations and the rule that the reviewer never sees the implementer's reasoning come from Vercel's [eve software factory template](https://github.com/vercel-labs/eve-software-factory-template).
- Specify, plan and tasks follow [GitHub Spec Kit](https://github.github.com/spec-kit/).
- The verify station follows Lauren Tan's seven verification layers: as much as possible is checked by deterministic tools, and agent judgement comes last.

## Autonomy

The level in `factory/autonomy.yaml` decides how far an agent may go in a zone without stopping. At level 1 the agent stops after every station. At level 3 it runs stations 3 to 5 on its own and stops only for the merge. Proposal approval and merge are human decisions at every level.
