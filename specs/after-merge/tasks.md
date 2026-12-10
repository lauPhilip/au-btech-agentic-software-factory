# Tasks: after the merge (phases C and D)

One pull request per issue. Every feature has unit tests in `test/` and a feature test in `test/feature/`.

- [ ] #305 This proposal and task list
- [ ] #234 Delivery config and runner: `factory/delivery.yaml`, only commits on `main`, `before` commands, deploy then smoke then rollback, `factory deliver <env> [sha]`
- [ ] #306 Deliver tab in the Wizard: a person presses Deploy, rollback asks unless `on_smoke_fail: auto` and every zone touched is level 3+
- [ ] #236 Short-lived credentials: `mint` command per secret, value only for that process, agents never inherit secrets
- [ ] #235 Production signals connector: `integrations/signals/`, `factory signals pull`, one issue per alert fingerprint
- [ ] #238 Follow-up links: reverts and reopened issues linked to the original PR and zone, in the schema and export
- [ ] #239 No duplicate proposals or PRs: reuse an open PR or branch for the same issue

Later: GitHub Deployments API record (open question), more alert sources.
