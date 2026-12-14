# Install Factory Wizard on Windows

Factory Wizard can be installed like any Windows program, so people do not need a terminal to use it.

## Get the setup file

1. Open the [latest release](https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/latest).
2. Download `Factory-Wizard-Setup-<version>.exe`.
3. To check it, compare `Get-FileHash .\Factory-Wizard-Setup-<version>.exe` in PowerShell with the line in `SHA256SUMS.txt`.

For a build of the newest `main`, open the latest green **Installer** run in the Actions tab. It keeps **factory-wizard-setup** for 7 days.
To build it yourself on Windows: `npm ci`, then `npm run wizard:dist`. The file lands in `dist/installer/`.

## Install

Run the setup file and click **Install**. It installs for your user only, so it needs no admin rights. It adds Factory Wizard to the Start menu and the desktop. IT can install it silently with `/S`.

The file is not signed yet. Windows shows "Windows protected your PC". Click **More info**, then **Run anyway**. Signing is planned (#193).

To remove it, use **Settings > Apps > Installed apps > Factory Wizard > Uninstall**.

## Updates

Once a day the Wizard asks GitHub for the latest release. When a newer one is out, an **Update** button shows on the taskbar. **Download** opens the release page; run the new setup file to update. Turn the check off on the Settings page, or for every computer with the environment variable `FACTORY_WIZARD_UPDATES=off`.

## What to install first

The installer does not include these, because most companies already manage them:

| Tool | Why | Get it |
| --- | --- | --- |
| Node 22 or later (with npx) | Starts the agents | nodejs.org/en/download |
| git | Branches and worktrees for threads | git-scm.com/downloads |
| GitHub CLI (`gh`) | Opens draft pull requests | cli.github.com, then `gh auth login` |

Your factory repo also needs `npm ci` once, so the Wizard can run its checks. If anything is missing, the Wizard shows it in a bar under the header.

## First start

A Welcome window says what a factory repo is: your repository with the template's `factory/` folder added. Press **Open a factory repo** and pick it, or **How to set one up** for the [setup guide](getting-started-windows.md). Next time it opens the last repo you used. It keeps the last 5.

IT can pin one repo by adding `--repo C:\path\to\repo` to the shortcut's target.

Then pick and sign in to an agent in the Project tab. See [wizard.md](wizard.md) for how the Wizard works.
