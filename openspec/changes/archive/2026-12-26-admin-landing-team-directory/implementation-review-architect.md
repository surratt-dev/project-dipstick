# Implementation review — Solution Architect (Ingrid Sollenberger)

Change: `admin-landing-team-directory` (#202). Branch `agent-team/202-admin-landing-team-directory`, `git diff main...HEAD`.

**Verdict: approve. 0 blocking, 3 should-fix, 5 nits.**

I read the design, the shared, backend and frontend diffs, and the structural, characterization and contract tests. I ran the frontend suite (62 files, 1049 tests), the shared suite (76 tests), and the backend admin-teams, structural and denial-audit tests (36 tests). All passed. I did not run the DB-backed integration tests or lint.

## Architecture checks

| Check | Result |
|---|---|
| `resolveLanding` is the single precedence source | **Pass.** It is defined once in `packages/shared/src/types/auth.ts` with a marked doc comment. It is called from `routes/auth.ts` (OIDC callback), `AuthenticatedLanding`, `NoTeamPage` and the `AdminLandingPage` 403 recovery. A grep of non-test source finds no other `/no-team`, `/sessions/new` or `/team/${…}` landing literals. The remaining hits are route declarations, a Link, `returnTo` and the session-creation navigation, none of which is landing logic. |
| Callback passes `canFacilitateSessions: false` | **Pass.** The comment explains it and says not to "fix" it. This keeps the zero-membership facilitator behaviour unchanged and keeps the carve-out client-side as before. |
| Five-key contract locked | **Pass.** `AdminTeamSummary` has a compile-time `Record<keyof …, true>` check and `expectTypeOf` in shared. The backend builds each row field by field in `toSummary`, with no spread and no `SELECT *`. The frontend `parseTeams` rebuilds field by field. Three layers enforce it. |
| `globalRole` stays off `AuthSession` | **Pass.** `canAdministerTeams` is computed from the same `users` row as `canFacilitateSessions`, not from the Redis blob. A type test asserts no `globalRole`. `/auth/session` now sends `no-store`. |
| Boundaries | **Pass.** There is a new route module, registered in `register-routes.ts`. The frontend page imports no topic, session, trend or vote module, and a test asserts that. The data gate is server-side. `AdminRoute` is documented as a UX hint and is the one admin-vs-not decision on the client. |
| Check order and error shape | **Pass.** The order is 401 from the global hook, then a live role read, then 403 with a data-independent body, then the list, then a fail-closed audit row, then 200. It matches the `admin-default-topics` sibling. `no-store` is set on every path, and 500s are generic. |
| Consistency with existing patterns | **Pass.** It uses the same audit seam, the same `applyTimingFloor`, the same `buildErrorEnvelope`, and an `AuditEventName` union extension. |
| Template team exclusion | **Pass.** It is excluded by a bind parameter on `DEFAULT_TOPICS_TEAM_ID`, with no literal in the SQL. |
| Sort determinism | **Pass.** `lower(name) COLLATE "C", id` does not depend on the database locale. |

## Deviations the engineer reported

1. **Members list gating in `TeamPage` (`showSessionMembers = isMember || !canAdministerTeams`).** *Judgment: accept.*
   - The "Members" list renders `session.teamMemberships`, which is the viewer's own memberships and not the team's. For a non-member admin it would show wrong content, or nothing for a zero-membership admin. The real member list is `MemberManagement`, keyed by the URL param, so hiding the wrong list is correct and minimal.
   - Non-admins are unaffected, because the predicate is true for them. `TeamPage.admin.test.tsx` and `TeamPage.test.tsx` cover this.
   - See S2 below. The underlying mislabel is pre-existing.
2. **Widened structural test (`topic-write-rate-limit-structural.test.ts`).** *Judgment: accept.*
   - The allow-list pinned the denial seam to one importer. The change deliberately reuses the seam (extended in place with optional `family`, `operation` and `reason` that default to today's values). Adding exactly `routes/admin-teams.ts` to the allow-list is the least-loosening edit. It is still an exact-equality list and not a wildcard.
   - The denial-audit unit test proves that defaults are unchanged and that the family reaches both suppression events. Together they are adequate.
   - The seam's name is now misleading (FU-8). That is fine as a deferred follow-up, since renaming here would widen the diff.
3. **UC-01 note placement.** *Judgment: accept, one caveat (N3).*
   - A traceability parenthetical was appended to the existing bullet "The no-team landing state should be informative." That is the bullet the change affects, and it records the admin exception without rewording a requirement.
   - The L351 to L353 acceptance-reference fix for the #202 AC is left to the coordinator, correctly.

## Findings

### Blocking
None.

### Should-fix

- **S1. Third copy of the inline "live role read then 403" block.** `admin-teams.ts` and `admin-default-topics.ts` (L247 onward) each hand-roll `SELECT global_role FROM users` followed by `isApplicationAdmin`. The security-relevant property, a live read on every call, now lives in two places that can drift. This is acceptable for this change, because extracting a helper would touch the #216 routes. Add it to the follow-up list (alongside FU-8) as "extract a `requireLiveApplicationAdmin` helper", so the next admin route does not copy it again.
- **S2. The "Members" section semantic is wrong beyond the admin case.** For any user, `TeamPage` lists the viewer's own memberships under "Members" regardless of the URL's team. The change fixes only the admin symptom with a role-keyed predicate. Record in follow-ups that the section should either show the URL team's members or be renamed. Do not widen it here.
- **S3. Landing-page 403 and 401 recovery relies on `refreshSession` identity and refs.** The mechanism is correct: the page decides from the *returned* session, recovers at most once per mount, and never loops. The tests in `AdminLandingPage.recovery.test.tsx` cover it. However, `refreshSession`'s widened return type (`AuthSession | null`) is a context API change. Confirm that no other `useAuth` mock in the suite returns `undefined` from `refreshSession` (the full suite passes, so this is satisfied now). Note it in the PR as an interface change.

### Nits

- **N1.** The `resolveLanding` table test computes its expected value with the same branching as the implementation, so it is partly an echo. It is saved by the exhaustive 8-row coverage, the explicit pin tests, and the independent characterization (`landing-characterization.test.tsx`) and matrix tests, which assert literal destinations and hop counts. No action is needed. Optionally convert the table to literal expected strings.
- **N2.** `resolveLanding` is a runtime function in a file named `types/auth.ts`. This is consistent with the existing `buildJoinLinkPath` precedent, so I am not asking for a move.
- **N3.** The UC-01 line numbers (L351/L353) are quoted in `follow-ups.md`. The file's current acceptance bullets sit at about L349–354 and I did not verify which line is "L353". Re-check before the coordinator edits the issue.
- **N4.** `AdminLandingPage` keys list items by `${teamId}-${index}`. Since team IDs are unique, `teamId` alone suffices. This is harmless.
- **N5.** The `/admin` route has no catch-all and no 404, which is the pre-existing app behaviour (noted as O4 in the tests). `AdminRoute` sends non-admins to `/`, so there is no dead end.

## Test quality

- The tests are meaningful, not tautological. The landing matrix and characterization suites were written green on unmodified code before the refactor, so they are real regression gates.
- The backend tests cover the exact-key `toEqual`, 403 body invariance, the fail-closed audit path and the baseline audit set (`admin-landing-baseline.ts` against the integration test).
- The frontend tests cover hostile names (bidi, markup, 500 chars), the href allow-list, exactly one request under StrictMode, timeout and unmount aborts, and the forbidden-wording scan.

## Unresolved items for owners (not engineering defects)

- FU-1 to FU-9 are unfiled, and `proposal.md` has no issue numbers. FU-9 (no CSRF control on team role and EM mutations) is a real finding, and so is the disabled CSP. Both are properly flagged for Security's pre-production review.
- The #202 AC3 amendment and the 5.6 Champion sign-off remain with the coordinator.
