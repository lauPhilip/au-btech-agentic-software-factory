# Code rules

| Rule | Enforced by |
| --- | --- |
| Comments only at the top of a file, describing what the file is for | `factory check comments` in CI |
| No comments on functions, classes or individual lines | `factory check comments` in CI |
| At most 300 lines of code per file | ESLint `max-lines` for TypeScript, `factory check file-size` for other files |
| Tooling is TypeScript, styles are SCSS using `brand/tokens/` | Review |

## When a file grows past 300 lines

Split it by responsibility, not by line count. Move a cohesive group of functions into its own module and import it.

## Why no function comments

Names and types should carry the meaning. A comment that explains what a function does usually means the function needs a better name or a smaller body. The file header is the one place to explain why the file exists.
