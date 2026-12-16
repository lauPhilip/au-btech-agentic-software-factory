# Worked example: eShopOnWeb

What happens when you add the factory to a real, older codebase. We used [eShopOnWeb](https://github.com/dotnet-architecture/eShopOnWeb) (MIT), an ASP.NET Core 8 web shop that Microsoft stopped updating in January 2025. It is small enough to read and old enough to have the problems a company codebase has: no owner, mixed styles, and a 550-line controller.

This page covers setup, the autonomy map and a first task. The task ran with a scripted agent in CI (#904). A run with a real agent comes next (#108).

## The codebase

| Folder | What it is | C# and Razor files |
| --- | --- | --- |
| `src/ApplicationCore` | Domain: basket, orders, catalog rules | 40 |
| `src/Infrastructure` | Database (Entity Framework) and identity | 30 |
| `src/Web` | The shop, MVC and Razor pages | 112 |
| `src/PublicApi` | REST API for the admin app | 35 |
| `src/BlazorAdmin`, `src/BlazorShared` | Admin app | 53 |
| `tests/` | Unit, integration and functional tests | 45 |
| `infra/`, `docker-compose*.yml` | Azure and Docker deployment | |

## 1. Copy the factory

We followed [Getting started](getting-started-windows.md) from commit `4da8212` of eShopOnWeb, on a branch `factory-setup`.

```powershell
uvx copier copy --vcs-ref HEAD gh:lauPhilip/au-btech-agentic-software-factory .
```

On our first run, Copier asked to overwrite the shop's `README.md`, `LICENSE`, `.gitignore` and `.github/dependabot.yml`, and copied our own specs. Now it keeps those files and copies only `specs/README.md` and the templates (#357).

On that first run, the factory's own TypeScript also landed in `src/`, next to the shop's code. Now Copier copies only the factory config, and the CLI comes in as a dev dependency (#359).

## 2. Install and check

```powershell
npm install --save-dev github:lauPhilip/au-btech-agentic-software-factory#<commit>
npm pkg set scripts.factory=factory
npm run factory -- init
npm run factory -- health --baseline
npm run factory -- check all
```

`factory init` puts the owner from Copier in `CODEOWNERS` and `factory/autonomy.yaml` (#358). All checks passed.

`factory health --baseline` saves the dead code the shop already has (three old script files), so only new dead code fails. Without it, every thread's checks failed on day one. The Wizard then kept asking the agent to fix code it never touched. See [Start in an old repo](code-health.md#start-in-an-old-repo).

Agents reach the internet only through the Wizard's proxy, and only the hosts in `agent_hosts`. The shop's web project fetches client libraries from cdnjs when it builds. So `dotnet test` failed until we added `api.cdnjs.com` and `cdnjs.cloudflare.com` to `agent_hosts` in `factory/wizard.yaml`. Copy the default list there too, since your list replaces it. The Wizard logs each refused host as `agent.blocked`, so you can see what to add. See [Agents](agents.md).

On our first run, committing the setup failed the size checks (153 files in one commit). The checks now let a commit through when it adds `.copier-answers.yml`, because Copier writes the whole factory at once (#351).

## 3. Map the zones

We started every code zone in manual mode and gave tests and docs more room. The shop's domain code holds the business rules and has no active owner. So it is a legacy zone. Agents must write tests that pin down today's behaviour before they change it.

```yaml
zones:
  - name: docs
    paths: ["**/*.md"]
    mode: auto
    owner: "@eshop-owner"
    gates: [ci]

  - name: tests
    paths: ["tests/**"]
    mode: auto
    owner: "@eshop-web-team"
    gates: [ci, human-review]

  - name: web
    paths: ["src/Web/**", "src/PublicApi/**", "src/BlazorAdmin/**", "src/BlazorShared/**"]
    mode: manual
    owner: "@eshop-web-team"
    gates: [ci, human-review]

  - name: core
    paths: ["src/ApplicationCore/**", "src/Infrastructure/**"]
    mode: manual
    owner: "@eshop-domain-expert"
    legacy: true
    gates: [ci, human-review]

  - name: governance
    paths: ["AGENTS.md", "rules/**", "factory/**", ".github/**", "infra/**", "docker-compose*.yml", "Directory.Packages.props"]
    mode: manual
    owner: "@eshop-owner"
    gates: [ci, human-review, decision-record]
```

Why these choices:

- **Deployment is governance.** `infra/`, the Docker files and `Directory.Packages.props` (all package versions) decide what runs in production, so they get a decision record like the rules do.
- **Tests in auto.** Agents may edit tests without asking, but people still review. This is where most early agent work should go.
- **Web and core in manual.** The agent asks before each edit until the team trusts it here.

`npm run factory -- check autonomy` passed.

## 4. Adapt the rules

The rules in `rules/` were written for a TypeScript repo. For a .NET team:

- In `rules/tests.md`, change `npm test` to `dotnet test`.
- The file checks (comments at the top, at most 300 lines) now read C#, set in `factory/files.yaml` (#360). They only check files a change touches. `ManageController.cs` has 550 lines, so the first agent change there must split it, or the zone owner records an exception.
- Add the team's own conventions, such as nullable reference types or the repository pattern, each with the check that enforces it, or "review" if there is none yet.

## 5. A first task, simulated

We had no agent sign-in on a test machine yet. So a scripted agent played the task, and a script clicked through the real Factory Wizard like a person. The `eshop` job in `.github/workflows/guide.yml` does this on Windows for every change to the guide or the demo. It uses the real .NET SDK, and the job keeps the screenshots for 30 days as `eshop-simulated-run`.

The task: "Basket totals are untested for empty baskets. Pin down what the code does today before anyone changes it."

1. The lead offers to start one thread. A person clicks **Start**.
2. The thread reads `Basket.cs` and two basket tests, then writes `specs/basket-total-items/proposal.md`. The `docs` zone is auto, so nobody is asked.
3. A person reads the proposal on the **Proposal** tab and approves it with a note.
4. The thread asks to edit `BasketTotalItems.cs`. The `tests` zone is manual, so a person clicks **Allow**.
5. It asks to run `dotnet test`, and a person allows that too. Two new cases pass: an empty basket has 0 items, and `RemoveEmptyItems` keeps the total.
6. The thread commits. **Diff and checks** shows the change, and **Run all checks** passes at that commit.

The whole run takes about 4 minutes. Most of it is the first `dotnet test`, which restores and builds the shop.

Getting there found six problems. Each is now fixed, and the job fails if one comes back:

- The format check crashed in a repo without Prettier (#978).
- Copier overwrote the shop's `.gitattributes` (#982).
- The dead-code check failed on old code until we saved the baseline (step 2).
- After an approval, the Wizard sent a repair prompt into the agent's next turn, and the two replies mixed (#1022).
- Agents could not reach NuGet, so `dotnet test` could not restore packages (#1051).
- The shop's build needs cdnjs, which `agent_hosts` must list (step 2).

## What we learned

| Found | Issue | Status |
| --- | --- | --- |
| Copier can overwrite the company's licence and readme | #357 | Fixed |
| Copier's owner question is not used | #358 | Fixed: `factory init` |
| Factory tooling mixes with the app's `src/` | #359 | Fixed: CLI is a dev dependency |
| The first setup PR fails the size checks | #351 | Fixed |
| File checks skip C# | #360 | Fixed: `factory/files.yaml` |
| Format check crashes without Prettier | #978 | Fixed |
| Copier overwrites `.gitattributes` | #982 | Fixed |
| Repair prompt mixes into the next turn | #1022 | Fixed |
| Agents can't reach NuGet or PyPI | #1051 | Fixed: default `agent_hosts` |

## Next

Run the same task with a real agent, on a machine with an agent sign-in (#108). Record where it differs from the scripted run, and the draft PR. To try a small local model instead, start the "Local model run" workflow by hand. It runs the task with Ollama and keeps the screenshots and a summary. On a CI machine without a GPU, qwen3:4b did not answer within 45 minutes. On your own PC, install Ollama and pull the model. Set `DEMO_REPO` to your set-up copy of the shop and `DEMO_MODEL` to the model. Then run `npx tsx test/demo/eshop-local.ts` from the template. It writes `summary.md` and screenshots to `DEMO_SHOTS`, and you can run it again. It keeps your `gh` sign-in.
