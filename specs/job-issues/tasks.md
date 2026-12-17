# Tasks: job results as GitHub issues

- [x] Proposal (this folder)
- [ ] Config: `issue`, `issue_match`, `issue_label`, `issue_output` on tool jobs, with unit tests
- [ ] `wizard/server/job-issues.ts`: when to open, duplicates, daily limits, secrets masked, "works again" comment; hook in `jobs.ts`; unit tests
- [ ] Feature test: a failing job opens one issue through a fake `gh`, a second fail adds none
- [x] Docs: `docs/tools.md` section "Job issues"
