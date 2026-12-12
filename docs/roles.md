# Roles

Who decides what in the factory. One person can hold several roles in a small team. Agents never hold a role that approves or merges.

| Role | Who it usually is | Decides |
| --- | --- | --- |
| Factory owner | A tech lead or head of development | The rules, the autonomy map, which agents and connectors are allowed |
| Zone owner | The team or person who knows that part of the code | Approves proposals and merges in the zone, asks to switch it to auto |
| Domain expert | The person who knows how a system or process really works, often outside IT | How connector tools are classified, what legacy behaviour must not change |
| Developer | Anyone who gives agents work | Writes the task, answers the agent's questions, reviews and opens the pull request |
| Agent | Claude Code, Codex, Gemini CLI or a local model | Nothing final. It proposes, implements and checks, then hands over a draft pull request |

## At each station

| Station | Agent | Developer | Zone owner | Domain expert | Factory owner |
| --- | --- | --- | --- | --- | --- |
| 1 Classify | Labels the task | Checks the labels | | | |
| 2 Propose | Writes the proposal | Reads it | **Approves** | Asked when a legacy zone or connector is involved | |
| 3 Specify and plan | Writes spec, plan and tasks | | | | |
| 4 Implement | Commits on a branch | Answers questions the autonomy map does not allow | | | |
| 5 Verify | Runs checks, attaches evidence | Looks at the evidence | | | |
| 6 Review and merge | | Reviews | **Approves and merges** | | |

## Changing the rules

- **Widen a zone:** the zone owner asks, the factory owner decides, and the decision goes in `factory/decisions/`.
- **Add a connector tool:** the domain expert classifies it as read, write, irreversible or deny. The factory owner approves.
- **Add or change a rule:** the factory owner approves, and the rule names the check that enforces it.

Set the people in `factory/autonomy.yaml` (zone owners) and `.github/CODEOWNERS` (who must approve each path).
