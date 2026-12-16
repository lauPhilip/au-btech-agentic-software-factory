---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-15
---

# Security rules for secrets and new packages

An agent works fast. It does not stop to ask if a key belongs in a file, or if a new package is safe. These checks look at every change before it leaves your PC. CI runs them again as a backstop.

| Rule | Enforced by |
| --- | --- |
| No key, token or password in any commit, not even one a later commit removes | `factory secrets` (Wizard after each turn, CI) and gitleaks in CI |
| A new package version has no known holes | `factory packages` (Wizard before a PR, CI) |
| A new package version uses a licence on the list | `factory packages` |
| A new package version is at least 7 days old and is on the npm registry | `factory packages` |
| A new package comes from the npm registry, not a git URL or another host | `factory packages` |
| A new direct dependency has at least 1,000 downloads a week | `factory packages` |
| A package that breaks a rule on purpose has one allow entry with a reason, an owner and a review date | `factory packages` |

The rules and the tool versions live in `factory/security.yaml`.

## When the secret scan fails

1. Rotate the key at once. Treat it as leaked, even if you have not pushed yet.
2. Rebuild the branch without the key. A new commit that deletes it is not enough: the old commit still goes up with the push. In the Wizard, stop the thread and start it again.
3. Keep keys out of the repo. Put them in the Wizard's key store or an environment variable.

A test fixture with a fake key can go in `secrets.skip`. A single line that only looks like a key can carry the comment `secretlint-disable-line`. A reviewer sees both.

## When the package check fails

- **Known hole:** pick a version without it. The link shows which versions are fixed.
- **Too new:** wait until the version is 7 days old. Most npm attacks spread through fresh versions and are found within days.
- **Not on the registry, or few downloads:** check the name. Agents sometimes make up a package name, and attackers register those names.
- **Licence or source:** pick another package, or ask the owner of the code zone.

If you still need the package, add an allow entry and let a person review it:

```yaml
packages:
  allow:
    - package: left-pad@1.3.0
      reason: The old billing code needs it until the rewrite
      owner: "@lauPhilip"
      review_by: 2027-06-15
```

The package check needs the network: known holes come from the OSV API and the rest from the npm registry. If it cannot reach them, it fails rather than pass blind. It checks npm lockfiles for now.
