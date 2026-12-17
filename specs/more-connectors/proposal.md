# Proposal: Billy, Zendesk, QuickBooks and browser sign-in

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** done (approved by Lau, 2026-12-16: keep working overnight with the recommended answers; all merged the same night)

## Problem

Round two left three systems in line (Billy, QuickBooks, Zendesk), and Xero only works on a paid plan. QuickBooks, and Xero's free plan, only let an app in after a person signs in once in a browser. After that the app keeps a refresh token, and each refresh gives a new one. Our mints cannot save that new token yet. Tracking issue #1220.

## Fit with intent

- **Verdict:** fits, as rounds one and two.
- **Says no to:** a hosted sign-in service. The browser sign-in runs on the PC and the tokens stay in the key store.
- **Cheapest test:** Billy and Zendesk on free trials; QuickBooks on Intuit's free sandbox company.

## Kill criteria

Same as round one: if by 2027-03-01 no adopter has connected a connector to a test system, stop here.

## Existing work to reuse

| Project, standard or pattern     | Link                                                                        | What we would reuse                                                           | Licence    |
| -------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------- |
| Rounds one and two               | `specs/top-connectors/`, `specs/next-connectors/`                           | Tool tables, mints, Connect form, tests                                       | Apache-2.0 |
| OAuth 2.0 for native apps        | RFC 8252                                                                    | Sign-in in the system browser, redirect to a loopback address                 |            |
| PKCE                             | RFC 7636                                                                    | Code verifier, so a stolen code is useless                                    |            |
| Billy API v2                     | https://www.billy.dk/api/                                                   | `X-Access-Token`, `/v2/<resource>`, `page` and `pageSize`                     |            |
| Zendesk OAuth client credentials | https://developer.zendesk.com/documentation/authentication/oauth-migration/ | `/oauth/tokens`, scope `read`, 30-minute tokens. API tokens end 30 April 2027 |            |
| QuickBooks Online Accounting API | https://developer.intuit.com/app/developer/qbo/docs/get-started             | `/v3/company/{realm}/query` with a SELECT, refresh tokens that rotate         |            |

## Domain examples

None. Read only.

## Options

1. **Browser sign-in in the Wizard, refresh token in the key store (chosen):** the Connect form gets a Sign in button. The Wizard opens the system browser with PKCE and catches the code on `http://localhost:<port>/callback`. It saves the refresh token encrypted. A mint may print new keys next to the token, and the Wizard saves them. Medium cost, low risk.
2. **Paste a refresh token:** the user gets one from the vendor's playground. Cheap, but it breaks at the first rotation because the mint cannot save the new one.
3. **Do nothing:** QuickBooks stays out, Xero stays paid only.

## Recommendation

Option 1, in this order:

1. Billy: a long-lived access token for one company, so `rotate_by` before review.
2. Zendesk: client credentials with scope `read` (API tokens are being retired).
3. A mint may print `"keys": {"NAME": "value"}`; the Wizard saves only names the connector lists under `keys`. `factory token oauth --refresh <VAR>` uses the refresh grant when that key is saved, and prints the new refresh token.
4. `signin:` in `connector.yaml` (authorize URL, token URL, scope, port, key) and the Sign in button.
5. Xero: the same connector can sign in with a browser, so the free plan works.
6. QuickBooks: browser sign-in, read through the query endpoint.

## Zones and autonomy

`integrations` (manual), `checks` (token and credentials), `wizard` (sign-in button). Tests use answers shaped from vendor docs and a fake sign-in server.

## Open questions

Answered with the recommended options (Lau said to keep going overnight):

- [x] Browser sign-in in the Wizard: yes, with PKCE and a loopback redirect.
- [x] A mint may hand back new keys, limited to names the connector lists: yes.
- [x] Zendesk on OAuth client credentials, not API tokens: yes.
