# Contributing

Thanks for helping build the Agentic Software Factory. This repository is built in public and follows the same rules it ships to adopters, so every contribution is also a test of the template.

## Start with a proposal

Every change starts with a short proposal before any code. Open an issue that covers:

- what problem the change solves
- which existing projects, standards or patterns could be reused, with links
- two or three options and the one you recommend
- open questions

A maintainer approves the proposal before work starts.

## Commit rules

- Each commit touches 2 to 3 files.
- A pull request changes at most 8 files. Split larger work into several PRs.
- Commit messages start with a tag in parentheses, such as `(add):`, `(fix):`, `(docs):`, `(refactor):`, `(test):` or `(chore):`.
- Every commit names the accountable human with a `Co-authored-by:` trailer. When an agent writes the commit, that is the person who directed it.
- Run `npm run hooks` once. Then each `git push` runs the rule, format and dead-code checks that CI runs, in a few seconds.

## Code rules

- Comments go only at the top of a file, to explain what the file is for. Do not comment functions.
- A file holds at most 300 lines of code. Refactor or split it when it grows past that.
- Tooling is written in TypeScript. Styles are written in SCSS and use the tokens in `brand/tokens/`.

## Test rules

- Extend an existing test where possible before writing a new one.
- A speed change shows before and after numbers from `npm run bench`. A change to long sessions also runs `npm run bench -- soak`.
- New behaviour needs a test that fails without the change.
- Every feature needs unit tests and a feature test that uses it the way a person does: run the `factory` CLI on a temp repo (`test/cli.test.ts`) or open Factory Wizard with the fake agent (`test/feature/`). See `rules/tests.md`. CI warns, but does not fail, when a pull request changes code and no test.

## Agents

Coding agents are welcome contributors. They follow `AGENTS.md`, open draft pull requests only and never merge. A human reviews and merges every change.

## Review

Pull requests need one approving review from a maintainer, and from the CODEOWNER of any area the PR touches. CI must pass.
