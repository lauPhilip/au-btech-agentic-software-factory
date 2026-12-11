# FAQ

Short answers to common questions, then fixes for common errors. Missing something? Open an issue.

## Questions

**Can an agent merge or push to main?**
No. Agents open draft pull requests. People approve the proposal and the merge, at every autonomy level.

**Does our code or data leave the company?**
Only to the agent's model provider, if you use a cloud agent. The Wizard sends nothing anywhere itself, and the event log stays on your machine. For code that must stay in-house, use a local model and mark the zone `local_only: true`. See [Choose an agent](agents.md).

**Which agent should we use?**
Start with one your company already has a contract for. Claude Code, Codex and Gemini CLI all work, and so do local models through Ollama. You can switch per project.

**What does it cost?**
The template is free (Apache-2.0). You pay for the agent's model use, unless you run a local model. Checks run on your own machines; GitHub CI is only a backstop.

**Do we need Node in our own codebase?**
No. Node runs the factory's checks and the Wizard. Your code can be .NET, Java, COBOL or anything else.

**How do we give agents more room?**
Measure first: see [Metrics](metrics.md). When a zone meets the bar in your decision records, raise its level by one and add a decision record. See [Roles](roles.md) for who decides.

**Can agents reach our other systems, such as an ERP?**
Yes, through a connector you build in `integrations/`. See [Connectors](connectors.md).

**We have no tests on our old code. Can we still start?**
Yes. Mark the zone `legacy: true`. Agents then write tests that pin down what the code does today before they change it. See [rules/legacy.md](../rules/legacy.md).

## Errors

**`winget` is not found.**
Update "App Installer" from the Microsoft Store, or install each tool from its website.

**A tool is not found right after installing it.**
Close PowerShell and open a new window, so it reads the new PATH.

**`npm install` fails while downloading Electron.**
A company proxy often blocks it. Set `HTTPS_PROXY` to your proxy, or ask IT to allow `github.com` and `objects.githubusercontent.com`, then run `npm install` again.

**Does the factory add code to my repository?**
No. Copier copies only rules, settings, docs and a checks workflow. The CLI is a dev dependency in `package.json`, and Factory Wizard runs from its own folder. Copier never touches your `README.md`, `.gitignore`, `.github/dependabot.yml` or `LICENSE`.

**`uvx copier copy` says no tags were found.**
Add `--vcs-ref HEAD`, as in [Getting started](getting-started-windows.md).

**A commit check fails.**
Read the message: it names the rule. Most often a commit touches more than 3 files, has no tag such as `(add):`, or misses the `Co-authored-by:` line. See [rules/commits.md](../rules/commits.md).

**The agent shows "Sign in first".**
In the Project tab, pick the agent and press Sign in, or paste an API key under it. Then start the thread again.

**The agent takes very long to answer.**
The first run downloads the agent, so wait or press Check again. A local model on a laptop is slow; see the hardware table in [Choose an agent](agents.md).

**Open draft PR is greyed out.**
Every file must be committed and every check must pass. The Diff and checks tab shows what is left. You also need `gh auth login`.
