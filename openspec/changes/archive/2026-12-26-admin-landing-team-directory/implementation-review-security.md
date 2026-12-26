# Security implementation review: admin-landing-team-directory (#202)

Reviewer: Tomás Ferreira, Senior Application Security Analyst
Scope: `git diff main...HEAD` for `routes/admin-teams.ts`, the denial-audit helper, `/auth/session`, the `routes/auth.ts` callback redirect, `AdminLandingPage`, `AdminRoute`, `AuthenticatedLanding`, `NoTeamPage`, `TeamPage`, `AuthContext`, and the shared types. I read the code and spot-checked the tests. I did not run the suite.

**Verdict: approve. No blocking findings. Two should-fix items and four nits.**

## Design conditions

- **C1: met.**
  - A missing `users` row gives `globalRole = null`, so `isApplicationAdmin` is false and the response is the same 403 (there is an integration test at about line 145).
  - The 500 uses `buildErrorEnvelope` with a fixed message and code. Raw errors are logged by SQLSTATE only and never sent.
  - Headers do not vary with data: `Cache-Control: no-store` is set on 200, 403 and 500. The 403 body differs only in `correlationId`.
- **C2: met.**
  - `family`, `operation`, `reason` and `routeTemplate` are all module constants (`ROUTE` and string literals). `endpoint` is built as `method + template` and never from `request.url`.
  - The helper comment states the rule.
  - An integration test sends a hostile 2,000-character query string and asserts it never reaches the row.
  - Defaults are unchanged, and the unit test covers the default row, the event, and both suppression events.
- **C3: met, option (a).**
  - `admin.teams_listed` is written fail-closed after the read and before the response.
  - Metadata is exactly `{ team_count }`, with `team_id` null and no ids or names.
  - A failed insert returns the generic 500 with no team data. Tests exist at about lines 227 and 310.

## Checklist from the task

| Item | Result |
|---|---|
| Order 401 → live role read → 403 | OK. The 401 comes from the global hook, and the handler reads `users.global_role` every call with no cache. |
| Uniform 403 | OK. |
| Fail-closed success audit | OK. |
| `no-store` | OK on the directory (200, 403, 500) and on `/auth/session` (set before the first return, so it covers the 401s too). |
| Query selects only the five keys | OK. Named columns, no `SELECT *`, and `toSummary` builds field by field. A new `teams` column cannot leak. |
| Template team excluded by id | OK. `t.id <> $1` with a bind parameter and no name comparison. |
| Denial helper | OK. |
| `/auth/session` flag | OK. `canAdministerTeams` and `canFacilitateSessions` are computed from the same `user` row, so they cannot disagree. `globalRole` is not exposed. |
| Callback redirect | OK. It reuses the already-resolved `user.globalRole` with no extra query. `canFacilitateSessions: false` is documented and preserves the existing behaviour. `returnTo` and join handling still run first through `validateReturnTo`, which is unchanged. |
| Frontend link, XSS | OK. See below. |
| TeamPage | OK. See below. |

## Findings

### Should-fix

**S1. Bidi and invisible-character stripping is incomplete** (`AdminLandingPage.tsx`, `BIDI_CONTROLS`).
- The regex covers U+202A–202E and U+2066–2069 only.
- It misses U+200E and U+200F (LRM and RLM), U+061C (ALM), and zero-width characters (U+200B–200D, U+2060, U+FEFF).
- Some of these can reorder text or make two team names look identical to an admin about to change roles. That is the R-6 threat.
- Fix: widen the class to `[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\u061C\uFEFF]`, or enforce it on team-name write.
- Also check the other places a team name is rendered for an admin (`MemberManagement` and the TeamPage heading), or file a follow-up. Today only the directory strips.
- Not blocking, because same-name teams are already prevented by the unique index on the case- and whitespace-insensitive name.

**S2. The shared denial limiter budget is per actor across both families.**
- A low-privilege account that burns its 10 default-topics denials in a window also suppresses its `admin.teams_list_denied` rows for that window.
- The log-only suppression event still fires, and docs/deployment.md records the SIEM note.
- This is accepted inherited behaviour, but I want the threat-model table in design.md to state it explicitly, since it came up in the design review as item 8. If the design already says so, close this.

### Nits

- **N1.** In `admin-teams.ts`, `emitAuditEvent` runs inside the same `try` as the INSERT. If it throws after the row is committed, the caller gets a 500 although the row exists. That is the safe direction (over-record), so I note it only. It matches the sibling routes.
- **N2.** The 500 for a role-read failure is returned to every caller, admin or not, and is not audited. This is correct and data-independent, so no action is needed. It could be worth a one-line comment in the route.
- **N3.** `encodeURIComponent(team.teamId)` after the strict UUID test is a no-op. It is harmless defence in depth, and I would leave it. The UUID regex is lower-case only, so an upper-case UUID from a future backend change would render as plain text rather than a link. That fails safe.
- **N4.** `TeamPage` hides the Topics link for non-member admins, and the code comment correctly says this is not access control. A non-member admin can still reach `/team/:id/topics` by URL and TOPIC-003..006 by curl. This is existing behaviour recorded as R-8 and FU-7. No change is requested here.

## Items verified clean

- **Frontend XSS.**
  - Names are rendered as React text, with no `dangerouslySetInnerHTML`.
  - `document.title` is fixed.
  - The link target is built only after the UUID test.
  - `parseTeams` rebuilds each object field by field and rejects malformed rows.
- **403 recovery loop.** The 403 recovery runs at most once per mount (a ref, not per click). It decides from the returned fresh session, not from a stale closure, and "Try again" is disabled while a request is in flight (F3).
- **Redirect paths.** `AdminRoute` sends non-admins to `/` with one `replace`, and `AuthenticatedLanding` and `NoTeamPage` both call `resolveLanding`. An admin never renders participant markup.
- **No extra data requests.** The admin page and `TeamPage` issue no request to `/topics`.
- **Types.** The `AuthSession` doc comment says "UX routing hint only. Not access control" (R-4).

## Open items outside this change (already tracked)

- **FU-9: CSRF on the role and EM mutation routes.** There is no `X-Requested-With` control on `routes/teams.ts`. This is a pre-existing gap whose practical impact rises with the directory. I will test it in the pre-production review and want it scheduled.
- **CSP is disabled** (`contentSecurityPolicy: false` in `app.ts`). Stored-XSS protection for team names rests on React escaping alone, so I treat CSP as absent. Please record it in the PR description.
- **Offboarded admin (R-3).** There is no disabled-user check, bounded by IdP refresh revocation and the 90-minute cap. This is accepted and documented.
- **F1.** Response-body assertions that the four member-management endpoints return no session content for a non-member admin were not part of this diff. I will verify them in pre-production.
