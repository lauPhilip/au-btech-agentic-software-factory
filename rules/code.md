---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Code rules

| Rule | Enforced by |
| --- | --- |
| Comments only at the top of a file, describing what the file is for | `factory check files` in CI, and ESLint `factory/top-comments` in the editor |
| No comments on functions, classes or individual lines | `factory check files` in CI |
| At most 300 lines of code per file | `factory check files` in CI, and ESLint `max-lines` for TypeScript |
| Every promise is awaited or handled, and none is passed where a plain value is expected. An `async` function awaits something | ESLint `no-floating-promises`, `no-misused-promises`, `require-await` |
| Templates only hold text, numbers or booleans; no type casts the compiler already knows; `??` for null or undefined objects; a `switch` on a union handles every case or has a `default` | ESLint `restrict-template-expressions`, `no-unnecessary-type-assertion`, `prefer-nullish-coalescing`, `switch-exhaustiveness-check` (type-aware, `src/` and `wizard/`) |
| No loose equality, no `var`, `const` when a value never changes, no reassigned parameters, no `any`, type-only imports marked, one import per module, at most 4 levels of nesting | ESLint (`eslint.config.js`) |
| A function has a complexity of at most 15, at most 60 lines and at most 5 parameters (pass an object instead) | ESLint `complexity`, `max-lines-per-function`, `max-params`; old ones in `eslint-suppressions.json`, which only shrinks |
| Tooling is TypeScript, styles are SCSS using `brand/tokens/` | Review |

## Which files count as code

`factory/files.yaml` lists the extensions per comment style: `c` (`//` and `/* */`: TypeScript, JavaScript, CSS, C#, Java, Kotlin, Go), `python` (`#` and `"""` docstrings) and `hash` (`#` only). Add your languages there. Files with other extensions are not checked.

## When a file grows past 300 lines

Split it by responsibility, not by line count. Move a cohesive group of functions into its own module and import it.

## Why no function comments

Names and types should carry the meaning. A comment that explains what a function does usually means the function needs a better name or a smaller body. The file header is the one place to explain why the file exists.
