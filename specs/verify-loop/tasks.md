# Tasks: verify loop inside Factory Wizard

One pull request per issue. Every feature has unit tests in `test/` and a feature test in `test/feature/`.

- [ ] #270 This proposal and task list
- [ ] #223 Check runner: named check commands in `factory/wizard.yaml`, results tied to a commit, out-of-date results shown and re-run
- [ ] #227 Test selection: only related tests after each turn, the full suite before a PR
- [ ] #226 Repair loop: send failures back to the agent, up to `repair_tries`, then stop as blocked with a named gap
- [ ] #224 Verify station: verifier thread in a fresh worktree at the commit, verdict logged with the commit
- [ ] #225 Acceptance record: `acceptance` event for proposal approvals and draft PRs, in the schema and the export

Later: a shared company runner that calls the same check runner (open question in the proposal).
