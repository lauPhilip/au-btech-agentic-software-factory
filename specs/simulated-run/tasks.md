# Tasks: simulated run

Each task is one pull request, part of #904.

- [x] Proposal
- [x] Scripted demo agent and the eShopOnWeb click-through script, run locally under Xvfb (#1025)
- [x] Windows job in `.github/workflows/guide.yml` that runs it and uploads the screenshots (#1025)
- [x] What the run showed, in `docs/example-brownfield.md` (screenshots stay in the CI artifact)
- [x] Optional: local-model run by hand (`workflow_dispatch`), log and screenshots kept (#1028)

Bugs the run found so far: #978 (fix #979), #982 (fix #984), #1022 (fix #1023), and the missing health baseline for an old repo (#1025).

Run notes: the run uses the real .NET SDK on windows-latest (it rolled forward to SDK 11). The Wizard keeps the real APPDATA there, because parallel NuGet restores in a fresh one broke NuGet.Config. The shop build also needs cdnjs.cloudflare.com in agent_hosts.
