# Install Factory Wizard

Factory Wizard installs like any other program on Windows, Mac and Linux. People do not need a terminal to use it. Windows is below; see [Mac](#mac) and [Linux](#linux) further down.

## Get the setup file

1. Open the [latest release](https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/latest).
2. Download `Factory-Wizard-Setup-<version>.exe` (Windows), `Factory-Wizard-<version>-mac-arm64.dmg` (Mac with Apple silicon), or `Factory-Wizard-<version>-linux-amd64.deb` or `-linux-x86_64.AppImage` (Linux).
3. To check it on Windows, compare `Get-FileHash .\Factory-Wizard-Setup-<version>.exe` in PowerShell with the line in `SHA256SUMS.txt`. On Mac and Linux, put `SHA256SUMS.txt` next to it and run `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`.

For a build of the newest `main`, open the latest green **Installer** run in the Actions tab. It keeps **factory-wizard-setup** (Windows), **factory-wizard-mac** and **factory-wizard-linux** for 7 days.
To build it yourself: `npm ci`, then `npm run wizard:dist` on the system you build for. The files land in `dist/installer/`.

## Install on Windows

Run the setup file and click **Install**. It installs for your user only, so it needs no admin rights. It adds Factory Wizard to the Start menu and the desktop. IT can install it silently with `/S`.

## If Windows warns you

The setup file is not signed yet, and few people have downloaded it, so Windows does not know it. You may see one of these:

- **Edge says the file isn't commonly downloaded** or might be unsafe. In the downloads list, open **...** on the file, pick **Keep**, then **Show more** and **Keep anyway**.
- **"Windows protected your PC"** when you run it. Click **More info**, then **Run anyway**.
- **No way past it.** Your company's IT may block unknown files. Ask IT to allow it, or download it in PowerShell, which skips the browser check: `Invoke-WebRequest <link to the .exe> -OutFile setup.exe`.

Check the file against `SHA256SUMS.txt` first, as above.

What is coming, so this goes away (#193, plan in [the signing proposal](../specs/signing/proposal.md)):

- **Microsoft Store:** the main way to install. Microsoft signs Store apps, so there is no warning, and the Store keeps it up to date.
- **A signed setup file** on GitHub, through free open source signing from SignPath Foundation.
- **winget,** so IT can run `winget install`.

See the [code signing policy](code-signing.md) for how builds are signed.

To remove it, use **Settings > Apps > Installed apps > Factory Wizard > Uninstall**.

## Mac

Factory Wizard for Mac runs on Apple silicon (M1 and newer). Intel Macs are not built yet.

1. Open the `.dmg` and drag **Factory Wizard** to **Applications**.
2. Open it from Applications. The first time, macOS says **"Factory Wizard" Not Opened**. The app is not notarized by Apple, which costs $99 a year. Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down, and click **Open Anyway** next to Factory Wizard. Confirm with your password. You only do this once.

If your Mac is managed by IT, it may not show **Open Anyway**. Ask IT to allow the app, or run `xattr -dr com.apple.quarantine "/Applications/Factory Wizard.app"` in Terminal after you checked the file against `SHA256SUMS.txt`.

To remove it, drag it from Applications to the Trash.

## Linux

Factory Wizard for Linux runs on x64.

- **Ubuntu or Debian:** `sudo apt install ./Factory-Wizard-<version>-linux-amd64.deb`. It adds Factory Wizard to the app menu and `factory-wizard` to your PATH. Remove it with `sudo apt remove factory-wizard`.
- **Other distros:** make the AppImage executable (`chmod +x Factory-Wizard-*.AppImage`) and run it. On Ubuntu 24.04 and newer, the AppImage stops at start because Ubuntu blocks its sandbox; use the `.deb` there.

## Tools from your shell

On Mac and Linux, an app started from the Dock or a menu does not see your terminal's PATH. So the Wizard reads PATH from your login shell once at start. It then finds Node, git and gh from Homebrew, nvm or `~/.local/bin`.

## Updates

The Store version updates through the Store. The setup file, Mac and Linux versions check GitHub once a day for the latest release. When a newer one is out, an **Update** button shows on the taskbar. Click it to see what changed.

| Version | How it updates |
| --- | --- |
| Windows setup file | Click **Update now**. The Wizard downloads the new version and checks the file. Then click **Restart to update**. It installs in the background, with no admin prompt, and starts again. If you quit instead, it updates when it closes. |
| Linux AppImage | Same as Windows. The new AppImage replaces the old file. |
| Linux `.deb` | Same, but Linux asks for your password, since installing a package needs admin rights. |
| Mac | Click **Download** and install the new `.dmg` the same way. Mac updates in the app need a paid Apple signature, which we don't have yet. |
| Microsoft Store | The Store updates it. |

Nothing downloads or installs until you click. If agents are working, **Restart to update** asks first, since restarting stops them. Turn the check off on the Settings page, or for every computer with the environment variable `FACTORY_WIZARD_UPDATES=off`.

Version 0.1.0 can't update itself yet. Install the next version once by hand; from then on, **Update now** works.

## What to install first

The installer does not include these, because most companies already manage them:

| Tool | Why | Get it |
| --- | --- | --- |
| Node 22 or later (with npx) | Starts the agents | nodejs.org/en/download |
| git | Branches and worktrees for threads | git-scm.com/downloads |
| GitHub CLI (`gh`) | Opens draft pull requests | cli.github.com, then `gh auth login` |

On a Mac, `brew install node git gh` gets all three. On Ubuntu, `sudo apt install git gh`, and Node 22 from nodejs.org, since apt's Node is often older.

Your factory repo also needs `npm ci` once, so the Wizard can run its checks. If anything is missing, the Wizard shows it in a bar under the header.

## First start

A Welcome window says what a factory repo is: your repository with the template's `factory/` folder added. Press **Open a factory repo** and pick it, or **How to set one up** for the [setup guide](getting-started-windows.md). Next time it opens the last repo you used. It keeps the last 5.

IT can pin one repo by adding `--repo C:\path\to\repo` to the shortcut's target.

Then pick and sign in to an agent in the Project tab. See [wizard.md](wizard.md) for how the Wizard works.
