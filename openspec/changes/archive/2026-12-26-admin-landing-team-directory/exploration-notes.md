# Exploration notes — #202 Admin landing / team directory
Perspective: Devon Calloway (Internal Champion). Explore mode; no code written.
Revision 2: incorporates the facilitator review (Priya Nair) and BA review (Marcus Delgado). Section 9 lists every decision. Section 10 lists what I rejected and why.

## 1. What Devon cares about here
The ritual's load-bearing rules are no-manager participation, simultaneous reveal, other-team facilitator, and no performance-tool drift. #202 touches none of them directly. It does touch the fourth, and a related one: **who can see across teams.**

`GET /api/v1/admin/teams` is the first endpoint that lists every team, so it is the first place a "cross-team comparison" surface could start. Devon would rather the feature not exist than exist with loose scoping. **The exact-key-set test (R-E3) is a release blocker, not a nice-to-have.**

Intent for the admin: someone who keeps the machinery working (roles, EM associations). They are not a viewer of team health.

Authority, quoted so reviewers don't depend on these notes. UC-01 (`requirements/use cases/01 - Identity and Access - Use Cases.md`, acceptance item at L353; the issue cites it as L351):
> An Application Admin with no team membership cannot access session content (votes, trend data, action items) for any team; admin access is limited to administrative data (membership lists, role assignments, EM associations, team metadata).

Goal: a team Devon has never spoken to, with a new admin who has never read the requirements. That admin lands somewhere that says what they can do, and nothing suggesting they can do more.

## 2. Ground truth in the code
**The bug: three places decide routing, and they disagree.**

| Place | Logic | Admin, 0 memberships |
|---|---|---|
| OIDC callback, `auth.ts` ~L575-598 | any active membership -> `/team/:first`, else `/no-team` | `/no-team` |
| `AuthenticatedLanding` (`App.tsx` L26-44) | membership -> team, `canFacilitateSessions` -> `/sessions/new`, else `/no-team` | `/no-team` |
| `NoTeamPage.tsx` | membership -> team, facilitator -> `/sessions/new` | participant copy |

- The `NoTeamPage` comment says the client guard is "the actual enforcement point" for the facilitator carve-out. The server doesn't know about roles at all.
- `AuthSession` has no admin signal. `canFacilitateSessions` is computed as `user.global_role === "facilitator"` in `/auth/session` (~L828). `globalRole` is deliberately not exposed (design D4).
- Backend for admins, team-scoped: `GET /api/v1/teams/:teamId`, `PATCH .../members/:userId/role`, `POST .../managers`, `GET .../members`.
- `/api/v1/admin/default-topics` (7 routes, admin-only) has **no frontend caller**.
- `/team/:teamId` renders `MemberManagement` keyed by the URL param, so a team-less admin who has a teamId already sees membership, role and EM controls. **The directory only links to `/team/:id`. No new per-team admin UI.**
- `teams` columns: `id, name, created_at, updated_at, created_by_user_id, deactivated_at`. No code path was found that sets `deactivated_at` (BA); it is probably always NULL today.
- Template team `__default_topics__` is a sentinel row; #214's `isTemplateTeam` guard treats it as "not a team".
- **Where teams come from (resolved, BA):** only the facilitator's first-session flow creates a team (`routes/facilitator-sessions.ts` ~L686, `INSERT INTO teams` in the same transaction as the draft session). No admin team-create path exists.
- **RANK (resolved, BA):** `role-map.ts` RANK is `application_admin 4 > engineering_manager 3 > facilitator 2 > senior_engineer 1` (a binding decision on #243). A user with both admin and facilitator claims gets `global_role = application_admin`, so `canFacilitateSessions = false`. The combined entry cannot occur.
- **Deny precedent (resolved, BA):** `admin-default-topics.ts` L40-50: `authMiddleware` 401, then live role read, then 403 with `recordMaintenanceDenial` (fail-open, bounded) and `applyTimingFloor` on every return.

## 3. Design

### 3.1 Routing: single precedence list
For an authenticated user, the post-login and `/` destination is, in order:
1. a valid join or `returnTo` redirect;
2. `/team/:firstTeamId` if there is at least one active membership ("first team" = existing behaviour, unchanged);
3. `/admin` if `canAdministerTeams`;
4. `/sessions/new` if `canFacilitateSessions`;
5. `/no-team`.

- Server callback, `AuthenticatedLanding` and `NoTeamPage` implement this. It is documented once, in a comment the other two cite.
- The server callback does not evaluate step 4. The client does (existing carve-out, not folded into the server in this change).
- Steps 3 and 4 never both apply (RANK). The order is kept in the list so it stays correct if flag logic changes, and a pinning test (R-R6) fails loudly if it does.
- Admin on `/` or `/no-team` directly: redirected to `/admin` **before render** (no flash of participant copy).
- Admin who is a member of a deactivated team: step 2 sends them there. Unchanged existing behaviour.

### 3.2 Admin who IS a team member
Decision: they land on their team, unchanged. The issue is a zero-membership defect; members aren't broken. `TeamPage` shows a link with visible text ("Admin") to `/admin`, rendered only when `canAdministerTeams` is true. Non-goal: "Landing for admins with memberships is unchanged. May be revisited separately." (The #243 oddity of landing an admin on a page they can't run sessions from is noted, not fixed.)

### 3.3 Capability flag
`AuthSession.canAdministerTeams: boolean`, computed server-side on each `/auth/session` call from `users.global_role === "application_admin"` (live read, never the Redis blob, matching the ~L825 precedent). I kept this name: the admin area manages teams' membership and roles, and that is all it does. `/auth/session` must not gain `globalRole` or any raw role value. This changes a public contract: list it under the proposal's API changes and update session schema/doc tests.

### 3.4 Endpoint: `GET /api/v1/admin/teams`
- 401 for anonymous, then live role read, then 403 for non-admins, matching `admin-default-topics.ts` ordering. Apply `applyTimingFloor` on every return (decision: yes, matching the sibling route). Denials are audited fail-open (bounded). Successful list reads are **not** audited, consistent with other reads; the engineer confirms against `audit-logging-operations` at spec time.
- Do not reuse `DEFAULT_MAINTENANCE_ADMIN_ONLY` (named for default-topic maintenance). Introduce a distinct admin-only code (working name `ADMIN_AREA_ONLY`) and denial-audit operation (working name `admin_teams_list`); engineer aligns names with existing conventions.
- Response: 200 `{ "teams": [...] }`, sorted by `name` ascending, case-insensitive, `id` as tiebreaker. Each element has **exactly** these keys: `teamId`, `name`, `memberCount`, `engineeringManagerCount`, `createdAt`, `deactivated`.
  - `memberCount` = memberships with `removed_at IS NULL`. It includes every active member regardless of role (EMs included). Engineer confirms which `team_memberships` role identifies an EM association before spec.
  - `engineeringManagerCount` is a count, not a boolean, so the UI can flag zero or several without a second call.
  - `deactivated` is a boolean derived from `deactivated_at`. The timestamp itself is not exposed.
  - The sentinel `DEFAULT_TOPICS_TEAM_ID` row is excluded.
  - Unpaginated. Soft ceiling "designed for hundreds of teams"; beyond that, pagination/search is a follow-up.
- `memberCount` vs UC-01 (decision, Devon sign-off): **included**. It is derived from the membership list, which the admin may already read in full at `/team/:id` and via `GET .../members`. A count discloses nothing that list doesn't. It is metadata, not session-derived, and has no per-user content. It also lets the admin spot a zero- or one-member team (a broken setup).
- Deactivated teams (decision): **included**, with `deactivated: true`, in normal name order. `/team/:id` still works for them, `topics.ts` and `content.ts` already treat them as existing, and an admin who deactivated one by mistake must be able to find it. Marked neutrally ("Deactivated"). Test seeds a deactivated team and asserts presence and flag.
- Explicitly out: session counts, last-session date, vote/trend/action-item data, per-user data, facilitator identity. "Last session" reads as a compliance report; no.

### 3.5 Landing page `/admin`
- Heading, one line saying what an admin can do ("Manage team memberships, roles and engineering manager associations."), the directory, sign out (existing mechanism).
- Directory rows: team name (links to `/team/:id`), member count, EM indicator, "Deactivated" marker where applicable. Neutral wording: "No EM linked", never "Missing manager". Rendered as text, wrapped (names are facilitator-supplied).
- Page title/heading says "Team directory". The words "dashboard", "overview" and "reports" are not used.
- Empty state (`teams: []`): heading, "No teams yet. Teams appear here once a facilitator starts their first session.", sign out. No instruction to create or join a team; no facilitation copy.
- Loading: neutral loading state, no participant text. 500/timeout: generic retry message; never falls back to participant copy or `/no-team`.
- **Default topics: omitted** (no frontend exists; a link or placeholder would be a dead affordance). Follow-up issue, referenced in non-goals.
- **Dev seed: cut.** Follow-up. The empty state is covered by an automated test with a zero-team fixture.
- Renders outside the shared nav layout (acceptance condition: the `/admin` route does not mount the shared navigation component).
- Endpoint is the gate: the page renders no team data until the endpoint returns 200, and renders nothing on 401/403 (see R-L4).

### 3.6 `TeamPage` for admins
- A link to `/admin` ("Admin"/back to team directory) on `TeamPage` only, when `canAdministerTeams`. It also serves as the way back from `/team/:id` to the directory. It is never rendered in session, reveal or facilitator-control views.
- A **non-member admin** sees no "Facilitate another team" block (already gated on `canFacilitateSessions`, never true for admins) and **no "Topics" link**. Verification task: confirm what the Topics screen's server gate does for admins; whatever it does, the link is not shown to a non-member admin, and no topic content is reachable from the directory path.
- Admin viewing `/team/:id` leaves **no member-visible trace**: no presence indicator, notification, or team-visible audit entry. Successful reads are unaudited. A task confirms that admin role changes and EM additions (existing behaviour) are no more visible to members than today; changing that is out of scope.

## 4. Requirements as testable statements

**Routing**
- R-R1 Zero-membership admin, no join/returnTo: ends at `/admin` after sign-in.
- R-R2 Admin with one membership: lands on `/team/:thatTeam`; `TeamPage` shows the `/admin` link.
- R-R3 Admin visiting `/` or `/no-team` directly: ends at `/admin`, redirect before render.
- R-R4 Must-not-regress matrix: role x membership count x entry point (callback, `/`, direct `/no-team`). Named rows:
  - **facilitator, 0 memberships: `/sessions/new` at all three entry points** (explicit row);
  - engineer / senior engineer / EM, 0 memberships: `/no-team`;
  - any role with a membership: team landing;
  - join/returnTo takes precedence for all.
- R-R5 **Non-admin non-regression:** for every non-admin user, the post-login destination and the number of redirect hops are unchanged. No extra `/admin` bounce. A test asserts hop count for facilitator and engineer paths.
- R-R6 Pinning test: an IdP user with both admin and facilitator claims gets `canAdministerTeams = true`, `canFacilitateSessions = false`, destination `/admin`.
- R-R7 `/auth/session` contains no `globalRole` or raw role value, before and after the change.

**Endpoint**
- R-E1 Engineer, senior engineer, EM, facilitator: 403 with the standard envelope and a denial audit row. Anonymous: 401.
- R-E2 Role demoted at the IdP, then the user signs in again: next `/admin/teams` call is 403 (live read).
- R-E3 **Exact key set** per element (`toEqual`, not `toMatchObject`). Response MUST NOT contain any other key, session-derived, vote, trend or action-item data, per-user identity, or facilitator identity. Release blocker.
- R-E4 Template team absent from response and page.
- R-E5 `/admin/teams` as non-admin returns the same status as an unknown `/admin/*` path would for that caller (no existence disclosure via differing status).

**Landing**
- R-L1 Non-admin navigating to `/admin` sees no admin copy and no team names; redirected through the normal landing logic (as if `/admin` were not theirs).
- R-L2 `[]` response: empty-state copy above, heading, sign out; no participant copy.
- R-L3 Clicking a team name reaches `/team/:id` with the existing membership/role/EM controls; no new per-team UI.
- R-L4 No render of team data before a 200; nothing rendered on 401/403.
- R-L5 The page MUST NOT render or link to any session, trend, vote or action-item route, `/team/:id/em/*`, or any join-link control.
- R-L6 "No participant copy" means: no text telling the user to join a team, ask for a join link, or start a session. No facilitator copy.
- R-L7 Admin link appears on `TeamPage` only when `canAdministerTeams`; test asserts it is absent for facilitator, participant and EM. Absent from session/facilitator views.
- R-L8 Non-member admin on `TeamPage`: no Facilitate block, no Topics link (tested).
- R-L9 Long names and markup in names render as text.

## 5. Risks (what could go wrong if the design drifts)
Each maps to a MUST NOT above.
1. Dashboard creep (last session, health score): R-E3, R-L5.
2. Existence disclosure / flash of admin content: R-E5, R-L1, R-L4.
3. Client-only enforcement: endpoint is the gate, live DB role read.
4. Template team leak: R-E4.
5. Raw `globalRole` in the client: R-R7.
6. Admin reaches session content via the directory: R-L5, R-L8, plus the Topics verification task.
7. Admin routed to participant flows (join links): out of scope (#243); the landing never presents "join a team" as an admin path.
8. Divergent redirect logic: one documented precedence list, one matrix (R-R4).
9. Exceptions becoming norms: no admin facilitate/participate switch; no dev bypass.
10. Facilitator regression from the routing refactor: R-R4 named row, R-R5.

## 6. Documented limitation
**Admins cannot facilitate.** This is a deliberate rule today: RANK is a binding decision on #243, and an IdP user with both claims is admin-only. It is recorded in the proposal as a known limitation. The admin landing says nothing about facilitation. A person who needs both functions must hold separate accounts or the role model must change in its own change. No special message is shown to a combined-claim user.

## 7. Failure and edge states
- Endpoint 500/timeout: generic retry; no fallback to participant copy.
- Loading: neutral state.
- Session expiry mid-visit: existing 401 handling.
- Stale `canAdministerTeams` client-side: the endpoint's 403 wins (R-L4).
- Directory scale: unpaginated, soft ceiling hundreds; sort by name is enough to ~a dozen teams without search. Revisit with search when the list becomes tedious.

## 8. Traceability
| Requirement | Source |
|---|---|
| R-R1, R-R3 | #202 AC1 |
| landing lists teams, links admin functions | #202 AC2 |
| R-E1, R-E3, R-E5 | #202 AC3; UC-01 L353 |
| R-R4 (engineers/EMs `/no-team`, facilitators `/sessions/new`) | #202 AC4 |
| R-R4, R-E1 matrix | #202 AC5 |
| informative empty state | UC-01 L110 |
| R-R6, section 6 | #243 / `role-map.ts` RANK |
| R-R7 | design D4 |

#202 acceptance text (from the issue, for the proposal to quote): AC1 zero-membership admin never sees participant `/no-team` copy after sign-in or on direct navigation; AC2 admin lands on a page listing teams and linking existing administrative functions; AC3 endpoint returns team metadata only, denied with no existence disclosure to non-admins, enforced server-side; AC4 zero-membership engineers/EMs still get `/no-team`, facilitators `/sessions/new`; AC5 tests cover redirect per role/membership combination and endpoint authorization.

## 9. Decisions (formerly open questions)
| # | Question | Decision |
|---|---|---|
| 1 | RANK / combined roles | Admin outranks facilitator; combined case does not occur. Pinned by R-R6; documented limitation (section 6). |
| 2 | Directory fields | `teamId, name, memberCount, engineeringManagerCount, createdAt, deactivated`. Last-session out. |
| 3 | Deactivated teams | Included, flagged, neutral marker. |
| 4 | Default topics UI | Omitted; follow-up issue. |
| 5 | Member-admin landing | Team landing unchanged, plus `/admin` link on `TeamPage`. |
| 6 | `TeamPage` for non-member admin | No Facilitate block, no Topics link (R-L8); verification task on the Topics gate. |
| 7 | Where teams come from | Facilitator first-session flow only; empty-state copy accordingly. |
| 8 | 401/403 ordering and audit | As `admin-default-topics.ts`; new admin-only error code and denial operation; timing floor applied; successful reads unaudited. |
| 9 | memberCount vs UC-01 | Included; derived from the membership list the admin may already read. |
| 10 | Dev seed | Cut; follow-up. |
| 11 | Specs | Two capabilities: `admin-landing` (route, page, routing precedence, flag) and `admin-team-directory` (endpoint contract, authz, audit), so the landing spec does not own an API contract. |

Follow-up issues to name in the proposal's non-goals: Default topics admin UI; admin session participation (#243); dev seed with teams; pagination/search; admin-with-membership landing revisit.

## 10. Feedback rejected or narrowed (with rationale)
- **Facilitator: message explaining "admins can't facilitate" to combined-claim users / admin landing mention it.** Rejected. Facilitation copy on `/admin` implies the admin can do it, and #243 and the RANK decision say otherwise. Documented as a limitation instead; the combined case cannot occur today.
- **Facilitator: treat the combined case as non-academic and keep it in play.** Accepted in part: recorded as an explicit limitation and pinned by test, but no behaviour change. Changing it is a role-model decision outside #202.
- **Facilitator: real-facilitator usability check as a gate.** Narrowed: a lightweight manual smoke of the facilitator login path before ship, performed by whoever merges, not a formal gate. The automated R-R4/R-R5 rows are the real protection.
- **Facilitator: "no member-visible trace of admin viewing" as a new capability.** Accepted as a constraint only (nothing built). Admin actions on existing endpoints are not changed by this work.
- **BA: consider renaming `canAdministerTeams`.** Kept; the area administers team membership and roles.
- **BA: separate "revisit" language for admin-member landing.** Accepted as a non-goal sentence only.
- **BA: soft ceiling and unbounded pagination.** Accepted; the ceiling is stated, pagination deferred. No search UI now.
- Everything else in both reviews is accepted as written (negative requirements, single-precedence list, Given/When/Then conversion, failure states, sign-out reuse, nav-layout acceptance, the Topics verification task).

## 11. Recommended shape (summary)
- Two capability specs: `admin-landing` and `admin-team-directory`.
- `GET /api/v1/admin/teams`: admin-only via live role read, fixed six-key set, template team excluded, deactivated flagged, denial audit fail-open, timing floor.
- `AuthSession.canAdministerTeams` (server-computed, never `globalRole`).
- One documented precedence list shared by callback, `AuthenticatedLanding`, `NoTeamPage`.
- `/admin` page: heading, directory, empty state, sign out; no Default topics, no session links.
- `TeamPage`: `/admin` link for admins only; no Facilitate/Topics for non-member admins.
- Tests: R-R4 matrix (incl. facilitator 0 memberships at all three entry points), R-R5 hop counts, R-R6 pin, R-E3 exact key set, endpoint authz, deactivated and template cases, empty state.
- Deferred: see follow-up list in section 9.
