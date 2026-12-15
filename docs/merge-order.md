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
