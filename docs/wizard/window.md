# Window and safety

The parts of Factory Wizard that hold the rest together: the header bar, the setup bar, how the window talks to the agents, and the event log. Back to the [feature map](feature-map.md).

![The setup bar under the header](img/setup-bar.png)

## Header bar (W1)

Code: `wizard/ui/app.ts`

| Part | What it does |
| --- | --- |
| Logo and FACTORY WIZARD | The brand. The bar is also the window's title bar, so you drag the window by it. On Windows and Linux the window buttons sit on the right; on a Mac the bar leaves room for the traffic lights. |
| Project | A list of the projects in `factory/projects/`. The one you pick is the one the lead and every page work on. |
| Waiting for you: n | Shows how many approvals wait for you, in threads, in the lead chat and on new-thread cards. Click it to open the first thread that waits. If the count goes up while the window is in the background, a desktop notification says so (W5, `wizard/ui/attention.ts`). |
| Error text | The last error or notice from the app, in red. If it mentions sign-in, it adds how to sign in. Sign-out warnings show here too. |
| Stop all | Stops every agent at once. |
| Reload | Reloads the window. Agents and threads keep running in the main process. |
| About | Version, licence and links in a small window. |

## Setup bar (W2)

Code: `wizard/ui/app.ts`, `wizard/server/setup.ts`

It shows only when something is missing. It looks for Node, npx, git and the GitHub CLI on PATH. It also looks for the repo's own packages (`node_modules`), which the checks need. A repo with no `package.json`, like a .NET or COBOL repo, needs none. Its `factory` check runs the Wizard's own copy of the CLI. Each line says how to fix it. Check again looks once more. The check only looks at files; it runs nothing.

## How the window talks to the agents (W3)

Code: `wizard/main.ts`, `wizard/preload.ts`, `wizard/protocol.ts`, `wizard/server/hub.ts`

- The UI is a Lit app built into `dist/wizard-ui` and loaded over a `wizard://` scheme. Only files in that folder are served, each with a strict Content Security Policy.
- The page is sandboxed with no Node access. The preload script exposes two things: send an event and listen for events.
- The main process runs the agents, the gate and the log. Messages go over Electron IPC to the event hub, which hands each type to one handler.
- The window cannot open new windows or navigate away from `wizard://`. Nothing listens on a network port.

## Event log (W4)

Code: `wizard/server/log.ts`. Settings: `event_log` in `factory/wizard.yaml`.

Every event goes as one JSON line to `.factory/wizard/<session>.jsonl`, in the shape of `factory/events.schema.json`. Each line says who decided: a person, the agent, the gate, the config or the Wizard. Gate lines also carry the rule, zone and level.

| Mode | What it does |
| --- | --- |
| `off` | Writes nothing |
| `local` (default) | Writes the log on this machine only |
| `research` | Adds the participant code, after the person says yes on first start |

The Settings page says which mode is on. Its **Add note** field writes a note to the log to mark a moment for later. The note goes on the open thread if there is one. There is no field while the log is off. See [Research use](../research.md) to export the log.

## Tests

- Unit: `test/ui.test.ts` (header counts what waits), `test/agents.test.ts` (setup check), `test/checks.test.ts` (wizard serves only files inside the built UI folder), `test/wizard.test.ts` (app finds its UI next to its own bundle; the log records who decided)
- Feature: `test/feature/agents.feature.test.ts` (setup bar says the repo needs npm ci), `test/feature/approvals.feature.test.ts` (Waiting for you)
- No feature test yet for the header bar, the window safety rules or the log
