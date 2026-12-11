# Domain knowledge

What the business knows and the code does not say: the rules, good examples, exceptions and the cases that must never happen.
Agents read these files before they propose or change code, and the Verify station checks a change against the examples.

The domain expert who owns a topic writes it. The `domain` zone in `factory/autonomy.yaml` is at level 1, so agents may suggest
changes here but a person approves them, and `CODEOWNERS` asks the owner to review.

## One folder per topic

```
domain/
  refunds/
    rules.md      # front matter with owner, then the rules in plain words
    examples.md   # one table of examples
```

`examples.md` holds one table with these columns:

| Column   | What goes in it                                              |
| -------- | ------------------------------------------------------------ |
| Case     | A short, unique name for the example                         |
| Input    | The situation, in business words                             |
| Expected | What the system must do                                      |
| Kind     | `good` (normal case), `exception` (allowed special case) or `never` (must never happen) |

`npm run factory -- check domain` checks that every topic has both files, an owner and a well-formed table.

Replace `refunds/` with your own topics. Start with the cases people argue about, the ones a new colleague gets wrong.
