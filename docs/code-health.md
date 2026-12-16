# Keep the code healthy

Agents add code fast. A change can work, pass its tests, and still leave things behind. It might be an export nobody uses, a second copy of a helper, or a package nobody imports. None of that breaks today's build. It makes the next change harder.

These guardrails catch that while the change is still small. They run in Factory Wizard after each agent turn, and in CI as a backstop. The idea comes from Dan Saattrup Smart's post [Agent Guardrails for Software Factories](https://www.saattrupdan.com/posts/2026-12-14-agent-guardrails-for-software-factories).

## What each guardrail catches

| Guardrail | Catches | Command |
| --- | --- | --- |
| Lint and types | Bugs a compiler or linter can see, like a promise nobody waits for | `npm run lint`, `npm run typecheck` |
| Size | Functions that are too complex, too long or take too many arguments | `npm run lint` |
| Format | Changed files that are not formatted | `factory format [range] [--write]` |
| Dead code | Unused files, exports and packages | `factory health` |
| Exceptions | Findings kept on purpose, each with a reason | `factory check health` |
| Duplicates | New code that repeats code you already have | Verify station |
| Project rules | Your own conventions, with the doc section that explains them | `factory check conventions`, `factory conventions --test` |

## Dead code

`factory health` runs the tools in `factory/health/tools.yaml`. `factory init` picks them for your stack:

| Stack | Tool | What it needs |
| --- | --- | --- |
| JavaScript, TypeScript | [Knip](https://knip.dev) | Node.js. List your entry files in `knip.json`. Unused whole files under `integrations/` are skipped, since Factory Wizard runs them. |
| Python | [Vulture](https://github.com/jendrikseipp/vulture), at 60% confidence | [uv](https://docs.astral.sh/uv/) |
| C#, .NET | The free analyzers IDE0051 and IDE0052 | The .NET SDK |

Set up the entry files first. A script, a CLI or a plugin can look unused, because nothing imports it.

A finding is a list to look into, not a list to delete. Some code looks unused but is not. Check the callers first.

## Start in an old repo

An old repo has many findings on day one. Nobody can fix them all before the check goes on. So save them once:

```sh
npm run factory -- health --baseline
```

From then on, only new findings fail. The old ones show as a cleanup list. When you fix some, run the command again. The baseline can only get smaller. Merge main before you drop an old export, since new code may use it.

The size rules in ESLint work the same way. They catch functions that are too complex (over 15), too long (over 60 lines), or take more than 5 arguments. The old ones are listed in `eslint-suppressions.json`. A new one fails. When you fix an old one, `npm run lint` fails until you shrink the file:

```sh
npx eslint . --prune-suppressions
```

Never add to the file by hand. To save a new old-repo baseline, run `npx eslint . --suppress-rule complexity --suppress-rule max-params --suppress-rule max-lines-per-function` once.

## Keep a finding on purpose

Add one entry to `factory/health/exceptions.yaml`. Name the tool, file and finding, and give a reason, the evidence, an owner and a review date. See [rules/code-health.md](../rules/code-health.md#exceptions). Wildcards are refused, so an entry cannot hide a whole report.

## Duplicates

The Verify station lists the new and changed functions in a change. The agent searches the repo for code that does the same thing under another name. For each one it decides: reuse, merge or keep. A reuse or a merge holds **Open draft PR** until the code changes.

If both must stay, add an exception with `tool: duplicates`. This uses the agent you already picked, so no code goes anywhere new. A company with its own embedding server can also run [Slopo](https://slopo.dev), with local models only.

## Project rules

Write rules no linter knows in `factory/conventions.yaml`. A rule picks files by path. Then it finds a regex, a code shape with [ast-grep](https://ast-grep.github.io), or any change to a path. The finding shows the doc section the rule cites, so the agent sees the fix right away.

Add good and bad examples to each rule, and test them:

```sh
npm run factory -- conventions --test
```

Add a rule when an agent makes the same mistake twice. The format follows [rulecast](https://github.com/syv-ai/rulecast), so you can move to it later on Linux or macOS.

The review loop logs what its reviewer finds. When a finding comes back, in two pull requests or in two files of one, `factory lessons` lists it. Then this prints a draft rule for it:

```sh
npm run factory -- lessons --rules
```

A person fills in the pattern and the examples, and opens it as a draft PR. Nothing is added by itself.

## Slow checks

A whole-repo scan can be slow. Give its check `stage: pr` in `factory/wizard.yaml`. It then runs once before a draft PR, not after every turn.
