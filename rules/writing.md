---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Writing rules

Plain English, short and clear. These rules cover docs, issues, pull requests and the text people see in Factory Wizard.

| Rule | Enforced by |
| --- | --- |
| A Markdown file scores 60 or more on Flesch Reading Ease (about grade 8) | `factory check writing` in CI |
| A new or changed sentence in a Markdown file has 20 words or fewer | `factory check writing` in CI |
| UI text, issues and pull requests follow the same two rules | Review |
| Reading text is 45 to 75 characters wide (at most `66ch`) | Review |
| Text contrast is at least 4.5:1 | Review |
| An icon next to text is no taller than the text line (20px) | Review |

## How the check reads a file

It scores the prose only. Code blocks, inline code, tables, headings and link targets are left out. Old sentences are not flagged, so a long sentence is fixed when someone edits it. `CHANGELOG.md`, `LICENSE`, `CODE_OF_CONDUCT.md` and `specs/` are skipped.

Flesch Reading Ease is 206.835 − 1.015 × (words per sentence) − 84.6 × (syllables per word). Higher is easier. Short sentences and short words raise it.

## How to fix a low score

- Split long sentences. One idea per sentence.
- Pick the short word: "use", not "utilise"; "help", not "facilitate".
- Use lists for steps and options.
- Name things the way people say them, not the way the code does.
