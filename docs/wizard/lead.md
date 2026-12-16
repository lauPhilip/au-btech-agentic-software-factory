# Lead chat

The middle column: talk to the project's lead agent. The lead plans the work and runs threads for it. It never edits code itself. Back to the [feature map](feature-map.md).

![The lead chat with an opened step group and a Markdown answer](img/lead-chat.png)

## Start the lead (L1)

Code: `wizard/ui/lead.ts`, `wizard/server/lead.ts`

Before it starts, the column says what the lead does and shows **Start lead for &lt;project&gt;**. The button needs a picked project.

The lead runs in the project's main repo, on the project's agent and model, with the project's connectors. It gets the project context at every start (see [Project context](#project-context-l10)). The title bar then shows the project, the agent and the lead's state (working or idle).

## Chat (L2)

Code: `wizard/ui/lead.ts`, `wizard/ui/items.ts`, `wizard/ui/steps.ts`, `wizard/ui/markdown.ts`

| Part | What it does |
| --- | --- |
| Your message | Shown as you wrote it, on the right with a small person icon. |
| Step group | The agent's tool calls and thoughts in a row fold into one line: ▶ with what it does now, ✓ with the number of steps and the last one, or ✗ with how many failed. A command is said in plain words, such as "Reading verify.ts" or "Running tests" (`ui/doing.ts`); the command itself shows when you open the group or the Terminal tab. Click to see each step. |
| Agent reply | Shows the pixel agent icon on the left, so the pane reads like a chat. Rendered as Markdown: headings, lists, tables, quotes, links and code blocks. Never as raw HTML. Icons are 20px and text lines at most 66 characters, per `rules/writing.md`. |
| Permission card | When the lead asks to use a tool the rules do not answer, in plain words, with the agent's options and Stop turn. See below. |
| Message box and Send | Enter sends, Shift+Enter adds a line. Send is off while the lead works. |

The chat scrolls to the newest item.

## What the lead may do (L3)

Code: `judgeLead` in `wizard/server/gate.ts`

| Tool | Answer |
| --- | --- |
| Wizard thread tools | Allowed |
| read, search, think | Allowed |
| edit, delete, move, execute | Refused: "start a thread for it" |
| Anything else | Asks you on a card in the chat |

## Thread tools (L4)

Code: `wizard/server/tools.ts`, `wizard/server/bridge.ts`, `wizard/mcp.ts`

The lead gets these tools through a small MCP server that the Wizard starts for it. Calls travel over a local socket with a per-run token, never a network port.

| Tool | What it does |
| --- | --- |
| `start_thread` | Starts a thread for one small task, on the project's agent, model and connectors. Refused when `max_parallel` threads are open. With several repos it needs `repo`; `change` links it to threads in other repos, and `after` names the repos whose part merges first. `context` names project context items to add to the brief, word for word. |
| `list_threads` | Lists threads with repo, change, after, branch and state. |
| `read_thread` | Reads a thread's state and what its agent said last. |
| `message_thread` | Sends a thread a follow-up. |
| `stop_thread` | Stops a thread, or marks it done and closes it. |
| `read_context` | Reads the project context: brief, notes, context files and my notes. |

## Project context (L10)

Code: `wizard/server/lead.ts`, `wizard/server/context.ts`, `wizard/server/tools.ts`

You set the context on the Project page (see [Context](projects.md#context-p17)). The Wizard reads it from disk each time the lead starts, so a restart always gets the newest text.

- On Claude agents it goes in the system prompt. It then stays when a long chat is compacted.
- Other agents get it at the top of the first message.
- When the context changes while the lead runs, its next message starts with "Project context changed" and the new text.
- The event log records the context's short hash on `lead.started` and `lead.context`.

Threads never get the whole context. That keeps them free of text they do not need. The lead writes what a thread needs into its brief. It can also name items in `start_thread`'s `context` list, like `["AGENTS.md"]`. The Wizard then adds those items word for word.

## "Start a thread?" card (L5)

Code: `wizard/ui/items.ts`, `wizard/server/approvals.ts`

When the project says `approval: ask`, each `start_thread` waits for you. The card shows the title and the task, with **Start** and **Decline**. After you answer it says Started or Declined. If you decline, the lead is told so. With `approval: auto` there is no card.

## Thread reports (L6)

Code: `report` in `wizard/server/lead.ts`

When a thread finishes a step, a short report shows in the chat as a card. The lead gets the reports too, batched, as soon as it is not busy, so it can plan the next step.

## GitHub sign-in (L7)

Code: `wizard/server/lead.ts`, `githubLine` in `wizard/server/github.ts`

When GitHub's sign-in state changes, the lead's next message starts with one line about it. If `gh` is missing or not signed in, the lead asks you to click Sign in to GitHub in the setup bar before it plans issue or pull request work.

## Several repos and linked changes (L9)

Code: `wizard/server/tools.ts`, `wizard/server/lead.ts`, `wizard/server/changes.ts`

When the project has several repos, the lead's first message lists them with their state, path and `about` line. It names the repo in each `start_thread`. Some repos take no threads: one not in the project, not checked out here, or read only. Then the thread does not start, and the lead is told why. The lead may read every linked repo. It never reads a zone that is closed (level 0) in that repo's autonomy map.

Work that spans repos is one thread per repo with the same `change` name, like `new-checkout`. When such a thread opens its draft PR, the body gets a **Linked change** section listing the other parts. The Wizard also comments the new PR's link on the parts that have a PR. So every PR links every other. Merge the parts in order, dependency first, when all are green. Duplicate checks only look within one repo.

The lead sets the order with `after`, such as the API part `after` the database repo. Its PR body then gets a `Depends-On: <url>` line per part it waits on, as in Zuul and Mergify. It opens its PR only once those parts have one. An order that loops back is refused when the thread starts. The `depends-on` check reads these lines (see `specs/merge-order/proposal.md`). While the Wizard is open, it asks GitHub every two minutes whether a part that others wait on has merged. When one has, it re-runs the `depends-on` check on the waiting parts and comments on them to say why.

The Classify station lists new issues from every linked repo, each with that repo's labels. The lead names the repo in `classify_issue`.

## Tests

- Unit: `test/context.test.ts` covers the context block, picks and the change notice.
- Unit: `test/wizard.test.ts` (lead starts with the project context and its GitHub state; the lead's gate; thread tools; MCP server; approval card; UI folds the lead chat), `test/properties.test.ts` (folding; Markdown)
- Feature: `test/feature/agents.feature.test.ts` (lead runs on the project's agent; steps fold; Markdown)
- No feature test yet for the lead gate, thread tools, approval cards or reports (tracked in #182)
