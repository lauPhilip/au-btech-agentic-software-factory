# Tasks: Windows installer for Factory Wizard

One pull request per issue. Every feature has unit tests in `test/` and a feature test in `test/e2e/`.

- [x] #180 This proposal and task list
- [x] #183 Load the icon and UI from inside the app, in dev and packaged mode
- [ ] #181 Pick the repo in the Wizard: folder dialog, `factory/` check, 5 recent repos in app data
- [x] #186 Setup check for Node, npx, git, gh and the repo's `node_modules`
- [x] #188 `electron-builder.yml` and `npm run wizard:dist`
- [ ] #190 CI job: build, silent install, launch the installed app, upload the setup .exe for 7 days
- [ ] #191 `docs/install.md`, linked from README and `docs/wizard.md`

Parked until a release: #193 code signing, #195 auto-update, #196 MSI for IT.
