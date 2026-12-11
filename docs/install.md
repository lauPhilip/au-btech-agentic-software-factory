# Install Factory Wizard on Windows

Factory Wizard can be installed like any Windows program, so people do not need a terminal to use it. There is no public release yet. Until then, the setup file comes from CI.

## Get the setup file

1. Open the latest green **Installer** run on `main` in the repository's Actions tab.
2. Download the **factory-wizard-setup** file at the bottom of the run. GitHub keeps it for 7 days.
3. Unzip it. You get `Factory-Wizard-Setup-<version>.exe`.

To build it yourself on Windows: `npm ci`, then `npm run wizard:dist`. The file lands in `dist/installer/`.

## Install

Run the setup file. It installs for your user only, so it needs no admin rights, and adds Factory Wizard to the Start menu and the desktop.

The file is not signed yet. Windows shows "Windows protected your PC". Click **More info**, then **Run anyway**. Signing comes with the first release (#193).

To remove it, use **Settings > Apps > Installed apps > Factory Wizard > Uninstall**.

## What to install first

The installer does not include these, because most companies already manage them:

| Tool | Why | Get it |
| --- | --- | --- |
| Node 22 or later (with npx) | Starts the agents | nodejs.org/en/download |
| git | Branches and worktrees for threads | git-scm.com/downloads |
| GitHub CLI (`gh`) | Opens draft pull requests | cli.github.com, then `gh auth login` |

Your factory repo also needs `npm ci` once, so the Wizard can run its checks. If anything is missing, the Wizard shows it in a bar under the header.

## First start

The Wizard asks you to pick your factory repo: the folder made from this template, with a `factory/` folder in it. Next time it opens the last repo you used. It keeps the last 5.

IT can pin one repo by adding `--repo C:\path\to\repo` to the shortcut's target.

Then pick and sign in to an agent in the Project tab. See [wizard.md](wizard.md) for how the Wizard works.
