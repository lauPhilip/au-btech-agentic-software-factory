---
name: legacy-analysis
description: Understand and pin down legacy code before changing it, by writing characterisation tests and updating the zone's feature map. Use before any change in a zone marked legacy in factory/autonomy.yaml.
metadata:
  owner: "@lauPhilip"
  version: "1"
  status: active
  review_by: "2027-06-11"
---

# Legacy analysis

Legacy code often does things nobody wrote down. Before changing it, record what it does today so the change shows exactly what moved.

## Steps

1. Find the zone in `factory/autonomy.yaml` and read its feature map. Note the domain expert who owns the zone.
2. Trace the code path the change touches: entry points, inputs, outputs, side effects such as files, database rows or messages.
3. Write characterisation tests that pin the current behaviour, including behaviour that looks wrong. Extend existing tests where they exist.
4. Run them and confirm they pass on the unchanged code.
5. Add what you learned to the feature map: what the code does, how to run it, quirks, open questions for the domain expert.
6. Only then make the change, in a separate commit, and let the tests show what changed.

## Rules

- Never "fix" surprising behaviour in the same pull request as the analysis. Raise it as a question for the domain expert.
- Never call production systems. Use the connectors in `integrations/` with sandbox credentials.
