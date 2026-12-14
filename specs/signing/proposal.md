# Proposal: install Factory Wizard without Windows warnings

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-14
- **Status:** approved

Proposal page: https://claude.ai/artifact/4fgfEWh9tTjUxmUJH4Kniu. Issue #771, part of #193.

## Problem

The v0.1.0 setup .exe is not signed and has few downloads. Edge blocks the download and SmartScreen says "Unknown publisher", so a company will not install it. We have no budget.

Signing alone does not end the warning on day one. SmartScreen also wants a history of clean downloads under the same publisher, and EV certificates no longer skip that ([Microsoft](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)).

## Fit with intent

Verdict: fits. Companies must be able to install the Wizard without a terminal or a scary warning. Says no to paid certificates for now. Cheapest test: one Store install on a clean company PC.

## Kill criteria

If the Store rejects the app and SignPath says no by 2027-03-01, look again at paid options (Certum, or Azure through an organisation).

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Microsoft Store, free individual account | [blog](https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/) | Microsoft re-signs MSIX packages; Store apps get no SmartScreen warning | Free |
| electron-builder appx target | [docs](https://www.electron.build/appx) | Builds the MSIX from our existing config | MIT |
| SignPath Foundation | [terms](https://signpath.org/terms) | Free signing for open source in GitHub Actions | Free for OSS |
| winget | [winget-pkgs](https://github.com/microsoft/winget-pkgs) | Install by command for IT teams | MIT |

## Domain examples

none

## Options

1. **Microsoft Store (MSIX):** free, no warning at all. Needs a Partner Center account (ID and selfie). Some company PCs block the Store.
2. **SignPath Foundation:** free, signs the .exe in CI with "SignPath Foundation" as publisher. They check project reputation and can say no. Needs a code signing policy page, a privacy note, MFA and an approval per release.
3. **winget:** free, no browser warning. Doesn't help people who download in a browser.
4. **Certum Open Source certificate:** EUR 49. Signing codes come from a phone, so it is hard to run in CI.
5. **Azure Artifact Signing:** about USD 10 a month. Individuals only in the US and Canada; an EU organisation can use it.
6. **Do nothing:** companies see "Unknown publisher" and most stop there.

## Recommendation

Options 1, 2 and 3, all free. The Store is the main route (Lau, 2026-12-14). Apply to SignPath now so the .exe on GitHub gets signed. Add winget once the .exe is signed. Until then the install guide explains the warning.

The Store updates the app itself, so the Store build turns off the Wizard's own update check.

## Zones and autonomy

`specs/` and `docs/` (manual), `wizard/` and `src/` (auto), `electron-builder.yml`, `package.json` and `.github/` (manual, CODEOWNER approval).

## Open questions

- [x] Is the Store OK as the main route? Yes (Lau, 2026-12-14).
- [ ] Store publisher name: Lau picks it when creating the Partner Center account.
- [x] Apply to SignPath now or later? Now; it costs nothing.
- [ ] Azure through Aarhus University: only if SignPath says no.
