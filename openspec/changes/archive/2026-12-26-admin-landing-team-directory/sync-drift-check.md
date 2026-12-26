# Sync drift check: admin-landing-team-directory (#202)

Checked main specs `admin-landing`, `admin-team-directory`, `first-access`, `project-structure` against `routes/admin-teams.ts`, `shared/src/types/auth.ts`, `routes/auth.ts`, `default-maintenance-denial-audit.ts`, `audit-logger.ts`, and the frontend `AdminRoute`, `AdminLandingPage`, `AuthenticatedLanding`, `NoTeamPage`, `TeamPage`, `AuthContext`. Spot-check by reading; tests were not re-run.

## Result: no blocking drift

Confirmed matching: five-key `AdminTeamSummary`; single SQL with named columns, `id <> $1` bind of `DEFAULT_TOPICS_TEAM_ID`, `ORDER BY lower(name) COLLATE "C", id`; live role read, missing user row gives 403 `ADMIN_AREA_ONLY`; `no-store` on 200/403/500; timing floor on every handler return; denial row via the extended seam (`family`/`operation`/`reason` optional, defaults kept); fail-closed `admin.teams_listed` insert with `{team_count}`; `AuditEventName` has both events; `/auth/session` returns `canAdministerTeams` from the already-read user row with `no-store`; one `LANDING-PRECEDENCE:` marker, `resolveLanding` called by the callback (`canFacilitateSessions: false`), `AuthenticatedLanding` and `NoTeamPage`; `AdminRoute` loading/`<Navigate to="/" replace>`; `AdminLandingPage` copy, UUID-only links, bidi/zero-width strip set, 10 s abort, 403 one-shot refresh using the returned session, no loop; `refreshSession` returns `Promise<AuthSession | null>`; `TeamPage` Admin link, `isMember`/`showTopicsLink`/`showSessionMembers`.

## Spec edits made
- `admin-landing`, `admin-team-directory`: filled in `## Purpose`.
- `admin-landing` (TeamPage requirement): the "no Facilitate block for a non-member administrator" sentence now says the block is driven by `canFacilitateSessions` only, which is never true for an administrator, rather than by `isMember`.

## Mismatches not fixable in specs (informational, no product code changed)
- `TeamPage` does not gate the Facilitate block on `isMember`/admin; it relies on `canAdministerTeams` and `canFacilitateSessions` being mutually exclusive. Behavior equals the spec today; it would diverge only if the flags ever overlap. Optional hardening: add `&& !session.canAdministerTeams` to that block.
- On a 401 the page calls `refreshSession()` and then shows the error text (the AuthContext redirect takes over). Consistent with the spec's "existing sign-in redirect applies", just noting the brief error state.
