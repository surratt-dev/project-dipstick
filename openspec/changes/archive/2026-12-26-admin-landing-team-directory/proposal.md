## Approval needed before implementation

**Contract change since Executive review (needs Champion and Executive acknowledgement).** The design review verified that team names are unique (migration 12, `lower(btrim(name))`), which removes the only stated consumer of `createdAt`. The directory element is now **five** keys: `teamId`, `name`, `memberCount`, `engineeringManagerCount`, `deactivated` (was six). This is a reduction of the fixed, CI-locked key set, in the safe direction (less surface), but it changes the contract the Executive reviewed, so Devon Calloway and the Executive Stakeholder should acknowledge it before section 2 starts. Also changed after design review, for the same acknowledgement: **successful directory reads are now audited** (`admin.teams_listed`, metadata `team_count` only), reversing the earlier "unaudited" decision, for consistency with the existing audited admin reads.

## Acknowledgements

Task 0.0 gate. The five-key reduction of `AdminTeamSummary` (`createdAt` removed) and the audited successful directory read (`admin.teams_listed`, metadata `team_count` only) were accepted by the direction approved in the prior Internal Champion (Devon Calloway) and Executive Stakeholder (Rachel) reviews. They will be re-confirmed in Devon's archive sign-off (task 5.6). Any further change to the key set needs a new proposal. Follow-up issue numbers (FU-1 to FU-9) are recorded here by the coordinator once filed (task 0.0).

## Why

Devon's concern is that the Health Check must be adoptable by a team he has never spoken to, run by people who have never read the requirements. That includes the Application Admin, the person who keeps the machinery working (roles, engineering manager associations). Today a new admin with no team membership signs in and is told, on `/no-team`, to ask for a join link. That is participant copy. It tells the admin the application is not for them, and it points at an action that is irrelevant to their job: an administrator keeps the machinery working and does not need a team to do it (UC-01 L354 allows membership but never requires it; an administrator may still redeem a join link). #202 closes that defect.

The change also opens the first endpoint that lists every team (`GET /api/v1/admin/teams`). That is the first place a cross-team comparison surface could start, and the ritual is about team health, never about comparing people or teams. So the load-bearing part of this proposal is what the directory refuses to show, not what it shows. Devon would rather the directory not exist than exist loosely scoped.

Authority: UC-01 (`requirements/use cases/01 - Identity and Access - Use Cases.md`, acceptance item at L353; the issue cites L351): *An Application Admin with no team membership cannot access session content (votes, trend data, action items) for any team; admin access is limited to administrative data (membership lists, role assignments, EM associations, team metadata).*

Issue #202 acceptance:
1. A zero-membership admin never sees the participant `/no-team` copy, after sign-in or on direct navigation.
2. The admin lands on a page that lists teams and links the existing administrative functions.
3. The endpoint returns team metadata only, is denied to non-admins with no existence disclosure, and is enforced server-side. *(Amended by this change: "no existence disclosure" means no disclosure of team existence, names, counts or content; the route itself answers `403` like the default-topics family. See decision B1 below. Issue #202's text should be updated on close, together with the UC-01 line reference L351 -> L353.)*
4. Zero-membership engineers and EMs still get `/no-team`; facilitators still get `/sessions/new`.
5. Tests cover redirect per role and membership combination, and endpoint authorization.

## What Changes

- **New capability `admin-team-directory`:** `GET /api/v1/admin/teams`, admin-only by a live database role read. It returns `{ "teams": [...] }` sorted by name. Each element has exactly five keys: `teamId`, `name`, `memberCount`, `engineeringManagerCount`, `deactivated` (`createdAt` was removed after design review: team names are unique, so it had no consumer). The template team is excluded, deactivated teams are included and flagged. Non-admins get `403 ADMIN_AREA_ONLY` with a fail-open denial audit row (existing seam, extended in place) and the timing floor; a successful read writes one metadata-only `admin.teams_listed` audit row (fail-closed, like the other admin-read audits); every response carries `Cache-Control: no-store`; anonymous callers get the global `401`, identical to the `401` of an unknown `/api/v1/admin/*` path.
- **New capability `admin-landing`:** the `/admin` page ("Team directory"), one routing precedence implemented once as the shared pure function `resolveLanding` (used by the OIDC callback, `AuthenticatedLanding` and `NoTeamPage`), and the `AuthSession.canAdministerTeams` flag. A single `AdminRoute` guard component decides admin vs non-admin for `/admin`.
- **API contract change (public):** `/auth/session` gains `canAdministerTeams: boolean`, computed live from `users.global_role`. It never gains `globalRole` or any raw role value (design D4). Session schema and doc tests are updated.
- **`TeamPage`:** an "Admin" link back to the directory, rendered only when `canAdministerTeams`. A non-member admin sees no Facilitate block, no Topics link and no session-derived "Members" list (the real list is `MemberManagement`).
- **`AuthContext.refreshSession`** now returns the fresh `AuthSession | null` and updates context state (needed for the 403 re-route without a loop).
- **Routing order (new, implemented once in `resolveLanding`, marker `LANDING-PRECEDENCE:` on its doc comment):** valid join or `returnTo` redirect; `/team/:firstTeamId` if any active membership (`removed_at IS NULL`; unchanged); `/admin` if `canAdministerTeams`; `/sessions/new` if `canFacilitateSessions`; `/no-team`. The 13-row routing matrix, with destinations and hop counts, is in `specs/admin-landing/spec.md`.
- **Failure destinations of `/admin`:** 401 -> existing sign-in redirect; 403 (stale flag) -> `refreshSession()` once per mount and re-route with the returned session; 500/timeout (10 s) -> "Teams could not be loaded. Try again." with a retry button.

## Capabilities

### New Capabilities
- `admin-landing`: `/admin` route and page, post-login and `/` routing precedence, `canAdministerTeams` session flag, `TeamPage` admin link.
- `admin-team-directory`: `GET /api/v1/admin/teams` contract, authorization, fixed key set, audit behaviour.

### Modified Capabilities
Decided now (grep of `openspec/specs/` done during proposal review):
- `first-access` (delta in this change): the requirement "No-team landing page" says a user with no memberships and `canFacilitateSessions = false` SHALL see `/no-team`, and the scenario "New user sees no-team page" says the same. Both are contradicted for a zero-membership administrator. Modified, with an added administrator carve-out and scenario.
- `project-structure` (delta in this change): "Shared auth-related types" says only the computed `canFacilitateSessions` boolean is present on `AuthSession`. Modified to add `canAdministerTeams` with the same live, never-cached, no-raw-role rules.
- `oidc-auth` (no delta): its "Role-blind authentication" requirement covers the sign-in flow up to session creation ("same redirect, callback and session creation sequence"); it says nothing about the post-callback destination. Nothing is contradicted.
- UC-01 L110 ("no-team landing state should be informative") has no admin counterpart; a traceability note is added to the use case (task 5.1): the admin's informative state is the directory.

## Constraints that must be preserved

These are the Devon-level constraints. Each is a MUST NOT in a spec scenario.
- **No performance-tool drift.** The directory carries no session counts, last-session date, vote, trend or action-item data, no per-user or facilitator identity. "Last session" reads as a compliance report; it is out. The exact five-key set is asserted with `toEqual` in `admin-teams.test.ts` plus a type-level test in `packages/shared`; CI fails on any added or removed key, and changing the set needs a new proposal approved by the Internal Champion and the Executive Stakeholder.
- **Admin is not a viewer of team health.** The page renders or links to no session, trend, vote or action-item route, no `/team/:id/em/*`, no join-link control.
- **No exceptions that become norms.** There is no admin facilitate or participate switch and no dev bypass. The no-manager rule and the other-team facilitator rule are untouched.
- **Structural, not preferential.** The endpoint is the gate (live role read each call); the client flag only chooses where to land. No setting makes the directory available to other roles.
- **No raw role in the client.** `globalRole` stays out of `/auth/session`.
- **No team-existence disclosure.** A non-admin or anonymous caller learns nothing about which teams exist, their names, counts or content from `/admin` or `/api/v1/admin/teams`; the `403` body is identical whatever the database holds. The route's own existence is not hidden (see B1).
- **No regression for facilitators and engineers.** Destination and redirect hop count are unchanged for every non-admin.

## Known limitation

**Admins cannot facilitate.** `role-map.ts` RANK is `application_admin 4 > engineering_manager 3 > facilitator 2 > senior_engineer 1` (binding decision on #243). An IdP user with both admin and facilitator claims gets `global_role = application_admin`, so `canFacilitateSessions = false`. The admin landing says nothing about facilitation, and no special message is shown to a combined-claim user. Someone who needs both functions needs separate accounts or a role-model change in its own change. A test pins the combined case. **Measuring it (Executive condition):** no new code is needed. `resolveRoleSet` already logs, on every such sign-in, the warning "OIDC role claim mapped to several roles; lower-precedence roles were discarded" with `resolvedRole: application_admin` and `discardedRoles` containing `facilitator` (`auth/account-resolver.ts`), and `users.roles` stores the full role set (#245), so `roles @> '{application_admin,facilitator}'` counts affected users. The follow-up issue (below) owns the decision and cites these two sources.

## Decisions recorded from the proposal reviews

- **B1 (existence disclosure), decided: amend, do not match.** Code check: the global `authMiddleware` `onRequest` hook answers any non-public URL without a session `401 session_expired`, before routing; an authenticated caller to an unknown path gets Fastify's default `404` (no `setNotFoundHandler` exists). So for anonymous callers the new route is already identical to an unknown path; for authenticated non-admins `403` differs from `404`. Spec: the route SHALL answer non-admins `403 ADMIN_AREA_ONLY` with a body that never varies with data, and the anonymous `401` SHALL equal the unknown-path `401`.
- **B2:** destinations for 401, 403 (stale flag) and failure are in the `admin-landing` spec.
- **B3:** routing matrix (13 rows, 4 entry points) is in the `admin-landing` spec.
- **M2:** an administrator may redeem a join link; `validateReturnTo` is the validator by name; its allow-list is unchanged.
- **M3:** "first team" is unordered existing behaviour (callback `LIMIT 1` without `ORDER BY`, client `teamMemberships[0]`); multi-membership tests assert "one of the user's active teams".
- **M4, M5:** template exclusion is by id in the `WHERE` clause; `memberCount` includes the EM and an administrator who is a member; facilitators are not a membership role. Decision recorded: an administrator's membership counts.
- **`createdAt`:** **removed after design review (E2).** The earlier justification (tell apart same-named teams) was false: migration 12 makes names unique case- and whitespace-insensitively. No other consumer exists. Reverses the earlier decision to keep it.

## Reviewer items rejected or narrowed (with rationale)

- **R1. Matching the unknown-path `404` for non-admins (BA B1 option 1): rejected.** It needs a custom not-found handler, a global change touching every route, to hide a route whose prefix is already public through `default-topics`. It would also make `/admin/teams` answer differently from `/admin/default-topics` for the same caller. The ritual's protection is the team data, not the route name; the amended wording protects that fully.
- **R2. A new audit row when an admin views a team (BA M1): rejected as new behaviour; the premise was corrected.** The earlier text claimed admin views write zero audit rows; that is false (`admin.membership_list_accessed` is written on every admin members read, `teams.ts` L436-455). "No member-visible trace" now means no notification, presence entry or realtime broadcast and no audit rows beyond the existing ones, which are not member-visible. Task 0.2 characterizes them; this change adds none to `/team/:id`. (The directory itself now writes `admin.teams_listed`; that is a different endpoint, see design D5.)
- **R3. A user-facing message or banner for admin-plus-facilitator users (BA, Exec): rejected.** It is a role-model question (#243), and a banner on the landing page is feature growth. Instead the known limitation is measured with existing logs and tracked by a follow-up issue.
- **R4. Adding `/admin` to the `returnTo` allow-list: rejected.** A zero-membership administrator reaches `/admin` by the precedence list anyway; an administrator with a membership who expires on `/admin` lands on their team page, one click from "Admin". The allow-list is security-reviewed (Tomás Ferreira's design review) and not touched for convenience.
- **R5. Ordering "first team" deterministically (BA M3): rejected here.** Adding `ORDER BY` changes non-admin behaviour, which this change promises not to do. Tests assert membership of the set; deterministic order is a follow-up.
- **R6. Performance acceptance ("500 teams in under N ms") (BA M1): narrowed.** Replaced by a statement-count test (exactly one list query). "Hundreds of teams" is a non-normative sizing note.
- **R7. Merge-gate items beyond the automated rows (manual smoke) stay non-gating.** The hop-count equality for non-admins is a hard gate (Exec); a manual facilitator login smoke is not.
- **R8. A new audit module or limiter (Exec 1): not built.** The existing `recordMaintenanceDenial` is extended in place with three optional parameters, applied at every hard-coded use (row, event, and both suppression emits); two new operation names join the `AuditEventName` union. If it grows past that, it is flagged to the Executive Stakeholder.
- **R9. Keeping `deactivated` (Engineer E16 suggested cutting it with `createdAt`): rejected.** It has a real consumer (the page marker, and finding a mistakenly deactivated team), costs one boolean, and adding it later is the same change-control process. Dead in production today; recorded.
- **R10. A new rate limiter for the directory (Security F3): rejected** (R8). Try again is disabled in flight; each admin read writes an audit row.
- **R11. Fixing CSRF on role/EM mutations (Security F2) and write-side team-name validation (R-6): not in this change.** Verified or filed as follow-ups (FU-9, FU-6); this change adds a `GET` and a display-only bidi strip.

## Non-goals and follow-ups

Each follow-up is filed as its own GitHub issue by the coordinator at the acknowledgement gate (task 0.0); none is built here. Issue numbers are recorded in the PR description. **Landing for admins who have memberships stays unchanged and is not revisited inside this change (Exec).**

- Default topics admin UI (the seven `/api/v1/admin/default-topics` routes have no frontend caller). Omitted so there is no dead link. Follow-up issue (FU-1).
- Admins who also hold the facilitator claim (known limitation above; relates to #243's RANK decision). Follow-up issue (FU-2), owner: Internal Champion with the BA.
- Admin session participation (#243).
- Dev seed with teams. The empty state is covered by a zero-team test fixture. Follow-up (FU-3).
- Pagination and search for the directory. Unpaginated; "hundreds of teams" is a sizing note. Follow-up when it gets tedious (FU-4).
- Deterministic "first team" ordering for the landing (R5). Follow-up (FU-5).
- Landing for admins who have memberships is unchanged (team landing). May be revisited separately.
- FU-6: write-side validation of team names (bidi, confusable characters) at team creation.
- FU-7: least privilege for admin cross-team topic *writes* (TOPIC-003..006); the directory removes the id-discovery barrier (threat model, design).
- FU-8: rename `recordMaintenanceDenial` and its file to a neutral name now that two families use it.
- FU-9: CSRF control on team role and EM mutations, only if task 0.5 finds none.
- An admin team-create path. Teams come only from the facilitator's first-session flow.
- Any new per-team admin UI. `/team/:id` already renders `MemberManagement` by URL param; the directory only links to it.

## Impact

- `packages/shared/src/types/auth.ts` (`AuthSession`, new five-key response type) and a new exported pure function `resolveLanding` (with the `LANDING-PRECEDENCE:` doc comment).
- `packages/backend/src/routes/auth.ts` (callback calls `resolveLanding`, `/auth/session` flag and `no-store` check), a new `routes/admin-teams.ts`, `auth/default-maintenance-denial-audit.ts` extended in place (optional `family`, `operation`, `reason`; defaults keep today's behaviour), and `auth/audit-logger.ts` (`AuditEventName` gains `admin.teams_list_denied`, `admin.teams_listed`).
- `packages/frontend`: `App.tsx` (`AuthenticatedLanding`, `/admin` route outside the shared nav layout), `NoTeamPage.tsx`, `TeamPage.tsx`, `auth/AuthContext.tsx` (`refreshSession` return type and state), new `AdminRoute` and `AdminLandingPage`; `AuthSession` test fixtures gain the required field.
- Tests: routing matrix (13 rows x 4 entry points), non-admin hop-count equality (hard gate), endpoint authorization, exact five-key set, audit rows (denial and success). No database migration.
- Spec deltas: `first-access` and `project-structure` modified; `admin-landing` and `admin-team-directory` added.
