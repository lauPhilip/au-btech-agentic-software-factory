# Decision rights

A sheet to fill in before the pilot, in a workshop with the people in [Roles](roles.md). For each decision, write down who proposes it,
who decides, who must be told, and what evidence the decision needs. Print it, or copy it into your own wiki. The "Default" column is
what the template assumes; change it to fit your company, and record the result in `factory/decisions/`.

| Decision | Default: proposes | Default: decides | Told | Evidence needed | Recorded in | Who in your company |
| --- | --- | --- | --- | --- | --- | --- |
| Start a pilot | Factory owner | Head of development | Team, works council | Baseline numbers, people and law checklist | Decision record | |
| Set the factory's goals (`factory/intent.yaml`) | Factory owner | Business lead | Team | Goals that name a metric | `factory/intent.yaml` | |
| Kill an idea | Agent (grill) or developer | Zone owner | Whoever asked for it | Grill result: no goal it serves | Issue closed as not planned | |
| Approve a proposal | Agent | Zone owner | Developer | Proposal with fit and kill criteria | Proposal status | |
| Merge a pull request | Developer | Zone owner | | Checks, Verify verdict | Pull request | |
| Widen or narrow a zone | Zone owner | Factory owner | Team | 20 merged agent PRs, 90% approval, no revert | Decision record | |
| Add a connector | Developer | Factory owner, domain expert classifies | Security | Sandbox run, classified tools | `integrations/<name>/connector.yaml` | |
| Allow the lethal trio in a project | Factory owner | Security lead | Domain expert | Why it is needed, what limits the risk | Decision record, `allow_trio` | |
| Change a domain rule or example | Developer or agent | Domain expert | Zone owner | The case that showed it | `domain/` | |
| Raise a thread's budget | Developer | Developer | | What the thread still has to do | `budget.added` event | |
| Stop all agents | Anyone | Anyone | Factory owner | None; stop first, ask later | `factory.stopped` event or `factory/STOP` | |
| Change the default agent or model | Factory owner | Factory owner | Team | A replay run on your own history | Decision record | |
| Deploy to production | Developer | Release owner | Support | Verify verdict, smoke check plan | Deploy record | |
| End the pilot | Factory owner | Head of development | Everyone involved | Exit criteria in the [rollout plan](adoption-guide.md#rollout-plan) | Decision record | |

Two rules hold whatever you fill in. An agent never decides anything final. The person who decides can always see the evidence in one place.

The Numbers tab shows how long each kind of decision waits for a person ("Decision latency" in [Metrics](metrics.md)). If one decision
always waits, it may sit with the wrong person. Or it needs a clearer rule, so the agent can go on without asking.
