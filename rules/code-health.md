---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-15
---

# Code health rules

Agents are good at adding code and bad at taking it away. A change can pass every test and still leave dead code or a second copy of a helper. These rules catch that while the change is still small.

| Rule | Enforced by |
| --- | --- |
| Code that nothing uses is removed, not kept "just in case" | Dead-code check (see below) |
| A finding we keep on purpose has one entry in `factory/health/exceptions.yaml` | `factory check health` |
| Each exception names one finding, a reason, the evidence, an owner and a review date | `factory check health` |
| No wildcards in an exception | `factory check health` |
| No new dead-code findings; old ones in the baseline only go down | `factory health` |
| A duplicate Verify finds is reused or merged, or kept with an exception (`tool: duplicates`) | Verify station holds the draft PR |
| A project rule has good and bad examples that pass | `factory conventions --test` |

## Exceptions

A finding is a list for an agent to look into, not a list of things to delete. Some code looks unused but is not. A script may be run by name, or a package may be loaded by path.

When that is the case, add one entry:

```yaml
exceptions:
  - tool: knip
    file: package.json
    name: axe-core
    reason: Loaded by path from the a11y check, not imported
    evidence: src/a11y.ts
    owner: "@lauPhilip"
    review_by: 2027-06-15
```

The evidence is where the real use is: the caller, the entry point or the config that loads it. Do not copy a whole report into the file. That makes the check quiet, but not useful.

## Tools and the baseline

List your dead-code tools in `factory/health/tools.yaml`. `format: knip` reads Knip's JSON. Any other tool prints one finding per line, like Vulture or `dotnet build`.

```yaml
tools:
  - name: knip
    run: npx knip --reporter json --no-exit-code
    format: knip
```

`factory health` runs them, drops the exceptions and fails on new findings only.

An old repo has many findings on day one. Run `factory health --baseline` once to save them in `factory/health/baseline.json`. From then on, only new findings fail. The old ones show as a cleanup list.

The baseline can only shrink. When you fix an old finding, run `factory health --baseline` again to lock that in. A finding cannot be added back that way. Before you drop an old export, merge main first and run the type check: new code may have started to use it.

The whole picture, with the tools per stack, is in [Keep the code healthy](../docs/code-health.md).
