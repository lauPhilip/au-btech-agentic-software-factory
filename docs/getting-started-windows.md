# Getting started on Windows

From a clean Windows 10 or 11 machine to your first agent proposal, in about an hour. You need a GitHub account and an existing repository you may change. ## The easy way: set up in Factory Wizard

1. Download `Factory-Wizard-Setup-<version>.exe` from the [latest release](https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/latest) and run it. [Install](install.md) has the details.
2. Start Factory Wizard. In the Welcome window press **Set up a new factory**.
3. Follow the six steps:
   - **Tools:** press **Install** next to each missing tool (git, Node, uv, GitHub CLI). If an agent fails with an npx cache error, press **Repair**.
   - **Your code:** pick your repo folder, or clone it from GitHub. It must have no unsaved changes.
   - **Questions:** your company name, the owner (filled in from GitHub), the starting mode (keep `manual`) and the first project.
   - **Set up:** copies the factory to a new branch `factory-setup` and runs the checks. A log shows each step. **Try again** starts at a failed step. **Undo** puts your repo back.
   - **Agent:** sign in to an agent and pick it for the project.
   - **Check and share:** read the files and zones it added. Then press **Commit and open a draft PR**, or **Commit only**.
4. Press **Open the Wizard**, then go on with [step 6, Map your zones](#6-map-your-zones) and [step 8, Your first task](#8-your-first-task).

The same setup runs in one terminal command, in your repo folder:

```powershell
npx -y github:lauPhilip/au-btech-agentic-software-factory#v<version> setup --organisation "Your company" --owner @you
```

The steps below do it by hand.

## In a terminal

Run every command in PowerShell.

## 1. Install the tools

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id astral-sh.uv -e
winget install --id GitHub.cli -e
winget install --id Microsoft.VisualStudioCode -e
```

Close PowerShell and open it again so it finds the new tools. Check them:

```powershell
git --version; node --version; uv --version; gh --version
```

Node must be 22 or newer.

## 2. Sign in to GitHub

```powershell
gh auth login --web
```

You sign in to the agent later, inside Factory Wizard.

## 3. Get your repository

```powershell
cd $HOME
gh repo clone your-org/your-repo
cd your-repo
git switch -c factory-setup
```

Work on a branch, so the factory arrives as a normal pull request your team can review.

## 4. Copy the factory into it

```powershell
uvx copier copy --vcs-ref HEAD gh:lauPhilip/au-btech-agentic-software-factory .
```

Copier asks three questions:

- **organisation:** your company name
- **owner:** the GitHub handle accountable for the factory, starting with `@`
- **starting_mode:** keep `manual`, so agents ask before each change

Copier copies only the factory's rules, settings and docs. It keeps your own `README.md`, `.gitignore`, `.github/dependabot.yml` and `LICENSE`, and adds nothing to your code folders.

## 5. Install the factory CLI and run the checks

```powershell
npm install --save-dev github:lauPhilip/au-btech-agentic-software-factory#<commit>
npm pkg set scripts.factory=factory
npm run factory -- init
npm run factory -- check all
```

Copier prints the exact install line, with the commit it copied from. npm adds the CLI to `package.json` as a dev dependency (it makes a `package.json` if you have none) and does not download Electron or the Wizard.

`factory init` puts your owner in `.github/CODEOWNERS`, on every zone in `factory/autonomy.yaml` and on every connector, and sets your starting mode. It also keeps only the checks in `factory/wizard.yaml` that your repo can run; the format check needs Prettier. It adds `.factory/` to `.gitignore`, since Factory Wizard keeps its local log there. Each top folder of your code gets its own zone, in your starting mode. Every check should show a tick. If one fails, read its message; it names the rule.

Then check the repo is ready for agents:

```powershell
npm run factory -- readiness --run
```

It runs each check in `factory/wizard.yaml` once and lists what would block an agent, with a fix for each line. A check that already fails, or a missing test command, makes every agent's work look broken, so fix those first.

## 6. Map your zones

Open the folder in VS Code (`code .`) and edit `factory/autonomy.yaml`. Give each part of your code a zone with paths, an owner and a mode. Start with `manual` for core and legacy code, and `auto` for docs and tests. Then give each zone its real owner, in `factory/autonomy.yaml` and `.github/CODEOWNERS`. The [adoption guide](adoption-guide.md) has a typical first map, and [Roles](roles.md) says who should own what.

Run `npm run factory -- check all` again, then commit and push, `package.json` and `package-lock.json` included:

```powershell
git add -A
git commit -m "(add): factory setup" -m "Co-authored-by: Your Name <you@example.com>"
git push -u origin factory-setup
```

This first commit holds the whole factory. The size checks let it through because it adds `.copier-answers.yml`; keep your own changes out of it.

Open a pull request on GitHub and let a colleague review it.

## 7. Install and start Factory Wizard

Download `Factory-Wizard-Setup-<version>.exe` from the [latest release](https://github.com/lauPhilip/au-btech-agentic-software-factory/releases/latest) and run it. [Install](install.md) has the details, such as what to do if Windows warns you.

Start Factory Wizard from the Start menu. The first time, a Welcome window opens. Press **Open a factory repo** and pick your repository folder.

The Wizard opens on its Desktop. The **Today** window has a **Get started** list. Each step ticks when it is done, and a click opens the right page. If a bar at the top says something is missing, install it and press **Check again**.

## 8. Your first task

1. Open **Project**. Press **New project**, give it a name, say what it is for, and give the GitHub repo as `owner/name`.
2. On the same page, pick an agent under **Agent** and sign in, or paste an API key. For company use, an API key is the safest choice. To use Codex, Gemini or a local model, see [Choose an agent](agents.md).
3. Press **Try each check**. Fix every line marked ✗ first, or each thread will stop on it.
4. Open **Workbench**. The lead chat shows a few starter tasks. Click one, or describe a small, safe task, such as "Add a README section on how to run the tests".
5. Approve the "Start a thread?" card. A thread starts in its own branch.
6. The agent writes `specs/<change>/proposal.md`. Read it in the thread's **Proposal** tab and approve or reject it.
7. Answer the agent's requests as they come. In a manual zone it stops often; that is the point.
8. In **Diff and checks**, read the change and the check results, then press **Open draft PR**.
9. Review and merge on GitHub like any other pull request.

To run the newest code instead of a release, clone the template and run `npm install`, then `npm run wizard -- --repo $HOME\your-repo`.

## On macOS or Linux

The steps are the same, with these differences:

- **Install:** on macOS, `brew install git node uv gh` and VS Code from its website. On Ubuntu or Debian, `sudo apt install git`, Node 22+ from [nodejs.org](https://nodejs.org/en/download), uv with `curl -LsSf https://astral.sh/uv/install.sh | sh`, and gh from [cli.github.com](https://cli.github.com).
- **Shell:** use Terminal with bash or zsh. The commands above work as written, but `cd $HOME` is `cd ~`.
- **Factory Wizard:** needs a desktop session. On a Linux server with no screen, run the checks only.
- **macOS:** the first start may ask to allow Electron in System Settings, Privacy and Security.
- **Local models:** install Ollama with `brew install ollama` or the script from [ollama.com](https://ollama.com/download), then follow [Choose an agent](agents.md).

These notes are not yet tested on a clean machine.

## Next

- [Adoption guide](adoption-guide.md): how to roll out to more teams and widen autonomy
- [Factory Wizard feature map](wizard/feature-map.md): every screen and button, and what it does
- [FAQ](faq.md): common questions and fixes
