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

Copier added 153 files and asked about four that already existed: `README.md`, `LICENSE`, `.gitignore` and `.github/dependabot.yml`. **Say no to all four.** Saying yes to `LICENSE` would replace the shop's MIT licence with ours (#357).

Three more things to know:

- The factory's own TypeScript lands in `src/`, next to the shop's code (#359).
- `CODEOWNERS` and `factory/autonomy.yaml` still name `@lauPhilip`. Replace them by hand (#358).
- Some of our own proposals in `specs/` come along. You can delete them (#357).

## 2. Install and check

```powershell
npm install
npm run factory -- check all
```

All checks passed. Then we committed the setup in one commit, and two checks failed:

```text
✗ commits: touches 153 files; each commit must touch 2 to 3
✗ pr-size: changes 153 files; a pull request may change at most 8
```

The setup is the one change that cannot be small. Merge it as an exception and say so in the pull request, until #351 is fixed.

## 3. Map the zones

We started every code zone at level 1 and gave tests and docs more room. The shop's domain code has no active owner and holds the business rules, so it is a legacy zone: agents must write tests that pin down today's behaviour before they change it.

```yaml
zones:
  - name: docs
    paths: ["**/*.md"]
    level: 3
    owner: "@eshop-owner"
    gates: [ci]

  - name: tests
    paths: ["tests/**"]
    level: 2
    owner: "@eshop-web-team"
    gates: [ci, human-review]

  - name: web
    paths: ["src/Web/**", "src/PublicApi/**", "src/BlazorAdmin/**", "src/BlazorShared/**"]
    level: 1
    owner: "@eshop-web-team"
    gates: [ci, human-review]

  - name: core
    paths: ["src/ApplicationCore/**", "src/Infrastructure/**"]
    level: 1
    owner: "@eshop-domain-expert"
    legacy: true
    gates: [ci, human-review]

  - name: factory-tooling
    paths: ["src/checks/**", "src/events/**", "src/cli.ts", "src/integrations.ts", "test/**", "wizard/**"]
    level: 1
    owner: "@eshop-owner"
    gates: [ci, human-review]

  - name: governance
    paths: ["AGENTS.md", "rules/**", "factory/**", ".github/**", "infra/**", "docker-compose*.yml", "Directory.Packages.props"]
    level: 1
    owner: "@eshop-owner"
    gates: [ci, human-review, decision-record]
```

Why these choices:

- **Deployment is governance.** `infra/`, the Docker files and `Directory.Packages.props` (all package versions) decide what runs in production, so they get a decision record like the rules do.
- **Tests at level 2.** Agents may edit tests without asking, but people still review. This is where most early agent work should go.
- **Web and core at level 1.** The agent stops after every step until the team trusts it here.

`npm run factory -- check autonomy` passed.

## 4. Adapt the rules

The rules in `rules/` were written for a TypeScript repo. For a .NET team:

- In `rules/tests.md`, change `npm test` to `dotnet test`.
- The file checks (comments at the top, at most 300 lines) only read TypeScript, JavaScript and CSS, so they do not check C# yet (#360). `ManageController.cs` has 550 lines; leave it until an agent works there.
- Add the team's own conventions, such as nullable reference types or the repository pattern, each with the check that enforces it, or "review" if there is none yet.

## What we learned

| Found | Issue |
| --- | --- |
| Copier can overwrite the company's licence and readme | #357 |
| Copier's owner question is not used | #358 |
| Factory tooling mixes with the app's `src/` | #359 |
| The first setup PR fails the size checks | #351 |
| File checks skip C# | #360 |

## Next

Run a first task with Factory Wizard: "Add a unit test for the basket total in `tests/UnitTests`". Record the proposal, the agent's requests, what the checks caught and the draft PR here.
