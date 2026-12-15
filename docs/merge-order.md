# Merge order across repos

A change can span repos, with one pull request per repo: the database, then the API, then the web shop. The API part must not merge before the database part. This page shows how the factory stops that.

## Depends-On lines

A pull request names each pull request it waits on in its body, one line each:

```text
Depends-On: https://github.com/acme/shop-db/pull/12
```

This is the same line Zuul and Mergify use. Factory Wizard writes it for you when the lead starts a thread with `after` (see [the lead](wizard/lead.md)). You can also add it by hand.

## The depends-on check

`npm run factory -- depends-on <pull request URL>` reads the body of that pull request and asks GitHub about each Depends-On line. It fails when a named pull request:

- is still open,
- was closed without merging, or
- can't be read, for example a private repo the token can't see.

It passes when every named pull request is merged, or when there are no Depends-On lines. In GitHub Actions you can leave out the URL: the check reads the pull request from the event. It needs `gh` and a token that can read the other repos.

## Make GitHub refuse a wrong order

Copier adds `.github/workflows/depends-on.yml`, which runs the check on every pull request and again when its body is edited. To block the merge, make its `depends-on` job a required check on `main`: Settings, Rules, add a branch rule, Require status checks, and pick `depends-on`. Do this in each repo of the change.

Private repos need a `DEPENDS_ON_TOKEN` secret: a fine-grained token that can read their pull requests.

## When a part merges

While Factory Wizard is open, it notices when a part merges. It then re-runs the check on the parts that wait on it, so they turn green without a push. When the Wizard is closed, re-run the job from the pull request's Checks tab.
