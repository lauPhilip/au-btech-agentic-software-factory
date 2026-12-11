---
owner: "@lauPhilip"
version: 1
status: active
review_by: 2027-06-11
---

# Architecture rules

Agents write code fast, and the shape of the system drifts first. A page talks straight to the database. A domain class
imports a web framework. Two modules import each other. Write the layer rules down as a check, so the check catches the drift.

| Rule | Enforced by |
| --- | --- |
| Each layer only depends on the layers below it | The `architecture` check in `factory/wizard.yaml` |
| No circular imports between modules | The `architecture` check |
| Shipped code does not import test code | The `architecture` check |
| A new rule or an exception comes with a decision record | Review (governance zone) |

## Pick the tool for your stack

Use a mature checker and run it as one entry under `checks:` in `factory/wizard.yaml`. The Wizard runs it after each agent turn
and the agent gets the failures back, like any other check.

| Stack | Tool | Check entry |
| --- | --- | --- |
| JavaScript, TypeScript | [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | `run: npm run -s architecture` |
| .NET | [NetArchTest](https://github.com/BenMorris/NetArchTest) (a test project) | `run: dotnet test tests/ArchitectureTests` |
| Java, Kotlin | [ArchUnit](https://www.archunit.org/) (a test class) | `run: ./gradlew test --tests '*ArchitectureTest'` |

## This repo

`.dependency-cruiser.cjs` holds four rules: the Wizard window does not import the Wizard server (and the other way round), shipped
code does not import tests, and nothing imports in a circle. Type-only imports do not count. Run it with `npm run architecture`.

## Example: eShopOnWeb

eShopOnWeb (see `docs/example-brownfield.md`) is a clean architecture: `ApplicationCore` holds the domain and must not depend on
`Infrastructure` or `Web`. A NetArchTest test in a new `tests/ArchitectureTests` project:

```csharp
[Fact]
public void ApplicationCore_does_not_depend_on_Infrastructure_or_Web()
{
    var result = Types.InAssembly(typeof(Microsoft.eShopWeb.ApplicationCore.Entities.BaseEntity).Assembly)
        .ShouldNot()
        .HaveDependencyOnAny("Microsoft.eShopWeb.Infrastructure", "Microsoft.eShopWeb.Web")
        .GetResult();
    Assert.True(result.IsSuccessful, string.Join(", ", result.FailingTypeNames ?? []));
}
```

And the check entry:

```yaml
checks:
  - name: architecture
    run: dotnet test tests/ArchitectureTests
```

Start with the one rule everybody already agrees on. Add a rule when review finds the same drift twice.
