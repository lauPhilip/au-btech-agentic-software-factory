---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Legacy code rules

Legacy zones are parts of the codebase with little test coverage, undocumented behaviour, or knowledge held by a few people. They are marked `legacy: true` in `factory/autonomy.yaml`.

| Rule | Enforced by |
| --- | --- |
| Start with characterisation tests that pin current behaviour | CI requires new or changed tests in the zone |
| No silent rewrites: refactors and behaviour changes go in separate PRs | Review |
| A domain expert for the zone approves every change | CODEOWNERS |
| Write down what you learn in the zone's feature map | Review |

## Characterisation first

Before changing legacy code, write tests that record what it does today, even where that looks wrong. Then change it, and let the tests show exactly what moved.

## Feature maps

Each legacy zone keeps a short feature map: what the code does, how to run it, known quirks, and who to ask. Agents read it before working in the zone and add to it after.
