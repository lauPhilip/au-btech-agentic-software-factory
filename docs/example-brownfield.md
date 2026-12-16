# Worked example: eShopOnWeb

What happens when you add the factory to a real, older codebase. We used [eShopOnWeb](https://github.com/dotnet-architecture/eShopOnWeb) (MIT), an ASP.NET Core 8 web shop that Microsoft stopped updating in January 2025. It is small enough to read and old enough to have the problems a company codebase has: no owner, mixed styles, and a 550-line controller.

This page covers setup and the autonomy map. Running a first task with a real agent comes next (#108).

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

## What we learned

| Found | Issue | Status |
| --- | --- | --- |
| Copier can overwrite the company's licence and readme | #357 | Fixed |
| Copier's owner question is not used | #358 | Fixed: `factory init` |
| Factory tooling mixes with the app's `src/` | #359 | Fixed: CLI is a dev dependency |
| The first setup PR fails the size checks | #351 | Fixed |
| File checks skip C# | #360 | Fixed: `factory/files.yaml` |

## Next

Run a first task with Factory Wizard: "Add a unit test for the basket total in `tests/UnitTests`". Record the proposal, the agent's requests, what the checks caught and the draft PR here.
