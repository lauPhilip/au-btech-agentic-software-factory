# Project context: factory

Standing context that the Factory Wizard gives the lead agent at the start of every chat. Keep it short. Agents propose changes to it in a small pull request.

## Goal

An open-source template that established organisations can adopt to build software with agents under human governance, in brownfield settings. It reuses existing practices (AGENTS.md, Agent Skills, Spec Kit, the autonomy map) rather than building from scratch.

## How we work

- Every change starts as a proposal that a person approves.
- Every pull request has its own small GitHub issue and closes it; decisions go on a tracking issue.
- Rules in `rules/`: 2 to 3 files per commit, at most 8 files per pull request, a tag like `(add):` or `(fix):`, comments only at the top of a file, at most 300 lines of code per file, extend existing tests first.
- Tooling in TypeScript, styles in SCSS.

## Roles

- The lead agent coordinates: it reads, writes issues, and starts and steers threads. It does not write code.
- Threads write code in their own worktree, under the autonomy map.
- People approve proposals, new threads (while approval is `ask`) and merges.
