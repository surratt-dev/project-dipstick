# admin-landing

## Purpose

Defines where an authenticated user lands after sign-in and on `/` (the single `resolveLanding` precedence shared by the OIDC callback and the client), the `canAdministerTeams` session flag, and the administrator's `/admin` team directory page and its way back from `TeamPage`.

## Requirements

### Requirement: One documented routing precedence decides the landing

After sign-in and on `/`, an authenticated user's destination SHALL be, in order: (1) a valid join or `returnTo` redirect; (2) `/team/:firstTeamId` if the user has at least one active membership; (3) `/admin` if `canAdministerTeams`; (4) `/sessions/new` if `canFacilitateSessions`; (5) `/no-team`.

Definitions:
- **Active membership** is a `team_memberships` row with `removed_at IS NULL`, the same predicate the directory counts use. A user whose memberships are all removed is treated as having zero memberships.
- **Valid `returnTo`** is a value accepted by the existing `validateReturnTo` (`routes/auth.ts`). Its allow-list is NOT changed by this change; `/admin` is not added (see proposal rejection R4). A valid join redirect is the one `executeJoinFlow` produces; an administrator may redeem a join link like any user.
- **First team** is existing behaviour and is not changed: the callback reads `LIMIT 1` with no `ORDER BY`, and the client uses `session.teamMemberships[0]`. Tests for two or more memberships SHALL assert that the destination is `/team/:id` for one of the user's active teams, not a specific one.
- **Hop** is one HTTP 3xx response or one React Router `<Navigate>` render between the entry request and the final URL.

Steps 2 to 5 SHALL be implemented exactly once, as the pure function `resolveLanding({ firstTeamId: string | null, canAdministerTeams: boolean, canFacilitateSessions: boolean }): string` exported from `packages/shared`, whose doc comment carries the marker `LANDING-PRECEDENCE:` and the written list. Step 1 is the callback's join and `returnTo` handling, which runs before the call; the client has no step 1 at landing time. The OIDC callback, `AuthenticatedLanding` and `NoTeamPage` SHALL each call `resolveLanding` and SHALL NOT re-implement the order. The callback SHALL pass `canFacilitateSessions: false` (the server does not evaluate step 4; commented at the call site), so the callback's destination for a zero-membership facilitator remains `/no-team`. The callback SHALL obtain the administrator test from the already-resolved `user.globalRole` and SHALL NOT add a database query for it. Acceptance: a source-scan test finds exactly one `LANDING-PRECEDENCE:` and finds that the three sites import `resolveLanding`; a pure table test in `shared` covers every combination of `firstTeamId` (null or present) and the two flags. For every non-admin user, for every row of the matrix below, the destination and the hop count SHALL equal the baseline recorded from the code before this change (characterization tests written and passing on the unmodified code first). That equality test is a hard gate: it blocks the merge.

#### Scenario: Zero-membership admin
- **WHEN** an administrator with no active membership signs in with no join or `returnTo`
- **THEN** the callback's redirect target is `/admin`, and `/no-team` is never requested

#### Scenario: Admin with one membership
- **WHEN** an administrator with one active membership signs in
- **THEN** they land on `/team/:thatTeam`, and the page shows the "Admin" link

#### Scenario: Admin navigates directly
- **WHEN** an administrator opens `/` or `/no-team`
- **THEN** the first committed render is a loading state or a `<Navigate to="/admin">`, and no text matching `/ask your facilitator|join link|not yet a member/i` is in the DOM at any commit

#### Scenario: Join and returnTo win
- **WHEN** any role arrives with a valid join or valid `returnTo` redirect
- **THEN** that redirect takes precedence over steps 2 to 5

#### Scenario: Rejected returnTo falls through
- **WHEN** an administrator with no active membership arrives with a `returnTo` that `validateReturnTo` rejects (`//evil.example`, `/\evil.example`, `https://evil.example`)
- **THEN** the callback redirects to `/admin`, never to the raw value, and the allow-list is unchanged

#### Scenario: Admin returnTo that the server will refuse
- **WHEN** an administrator with no membership arrives with a valid `returnTo` of `/session/:id` for a session they may not read
- **THEN** they land on that route and see its existing denial state, not `/no-team`

#### Scenario: Combined claims (known limitation)
- **WHEN** an IdP user carries both admin and facilitator claims
- **THEN** `users.global_role` is `application_admin`, `canAdministerTeams` is true, `canFacilitateSessions` is false, and the destination is `/admin`

#### Scenario: One definition
- **WHEN** the repository is searched for `LANDING-PRECEDENCE:` and for the callers of `resolveLanding`
- **THEN** the marker matches exactly once, and the callback, `AuthenticatedLanding` and `NoTeamPage` each import and call `resolveLanding`

#### Scenario: Exhaustive precedence table
- **WHEN** `resolveLanding` is called for every combination of `firstTeamId` (null, present), `canAdministerTeams` and `canFacilitateSessions`
- **THEN** the result is `/team/<id>` whenever `firstTeamId` is present, else `/admin` if administrator, else `/sessions/new` if facilitator, else `/no-team`

### Requirement: The routing matrix is enumerated and tested at each entry point

Every row below SHALL be a test case (`test.each`), asserted at four entry points: OIDC callback with no join or `returnTo`, `/`, `/no-team`, and `/admin`. Backend rows assert the callback redirect target; frontend rows assert the final router location and the hop count with a mocked `/auth/session`. For `/admin`, a non-admin SHALL end at the same final URL as `/` for that row, in `hops(/) + 1` hops; an administrator stays on `/admin` in 0 hops. The five role values are `application_admin`, `engineering_manager`, `facilitator`, `senior_engineer` and the default role (`engineer`).

| # | Role | Active memberships | join / returnTo | Callback | `/` | `/no-team` |
|---|---|---|---|---|---|---|
| 1 | application_admin | 0 | none | `/admin` (1 hop) | `/admin` (1) | `/admin` (1) |
| 2 | application_admin | 0 | valid join | join target | n/a (callback only) | n/a |
| 3 | application_admin | 0 | valid `returnTo`; and rejected `returnTo` (`//evil.example`, `/\evil.example`) | valid: the `returnTo`; rejected: `/admin` (1 hop) | n/a | n/a |
| 4 | application_admin | 1 | none | `/team/:id` (1) | `/team/:id` (1) | `/team/:id` (1) |
| 5 | application_admin | 2+ | none | `/team/:one-of-them` | same | same |
| 6 | application_admin + facilitator claims | 0 | none | `/admin` (1) | `/admin` (1) | `/admin` (1) |
| 7 | facilitator | 0 | none | `/no-team` then `/sessions/new` (2) | `/sessions/new` (1) | `/sessions/new` (1) |
| 8 | facilitator | 1+ | none | `/team/:id` (1) | `/team/:id` (1) | `/team/:id` (1) |
| 9 | senior_engineer, default role | 0 | none | `/no-team` (1) | `/no-team` (1) | `/no-team` (0) |
| 10 | engineering_manager | 0 | none | `/no-team` (1) | `/no-team` (1) | `/no-team` (0) |
| 11 | engineering_manager, senior_engineer, default role | 1+ | none | `/team/:id` (1) | `/team/:id` (1) | `/team/:id` (1) |
| 12 | every role | only removed memberships | none | as the same role's zero-membership row (1, 7, 9, 10) | same | same |
| 13 | facilitator, senior_engineer, default role | 0 | valid join or `returnTo` | that target | n/a | n/a |

Hop counts for non-admin rows (7 to 13) are the baselines from the unmodified code, to be confirmed by the characterization tests before the refactor; if a measured value differs from the table, the measured value wins and the table is corrected in the same change. Rows 1, 4 to 6 are new behaviour. The destination for `/admin` of any non-admin is the row's `/` destination.

#### Scenario: Matrix row passes at every entry point
- **WHEN** each row is executed at the callback, `/`, `/no-team` and `/admin`
- **THEN** the final URL and hop count equal the table, and for rows 7 to 13 equal the pre-change baseline

#### Scenario: Participants unchanged
- **WHEN** a senior engineer, default-role user or engineering manager with no active membership signs in
- **THEN** they end at `/no-team` with the participant copy of `first-access`

#### Scenario: Removed memberships
- **WHEN** every membership of a user has `removed_at` set
- **THEN** the user is routed as in the zero-membership row for their role

### Requirement: The session exposes `canAdministerTeams` and never a raw role

`/auth/session` SHALL include `canAdministerTeams: boolean`, computed on each call from a live read of `users.global_role` through `isApplicationAdmin`, never from the Redis blob. `/auth/session` SHALL NOT contain `globalRole` or any raw role value. The session-schema and API-contract documentation tests SHALL be updated for the new field.

#### Scenario: Flag per role
- **WHEN** each of the five roles calls `/auth/session`
- **THEN** only `application_admin` gets `canAdministerTeams: true`, and in no response are `canAdministerTeams` and `canFacilitateSessions` both true (both flags are computed from the one `users` row the handler already reads; no second read of `global_role`)

#### Scenario: Session response is not cacheable
- **WHEN** `/auth/session` responds
- **THEN** the response carries `Cache-Control: no-store` (added by this change if absent)

#### Scenario: Flag is live
- **WHEN** a user's `users.global_role` is changed in the database between two `/auth/session` calls on one session
- **THEN** the second response reflects the new role

#### Scenario: No raw role
- **WHEN** `/auth/session` responds for any of the five roles
- **THEN** the set of top-level and `user` keys equals the full documented key set, and no value equals a `global_role` label

### Requirement: The `/admin` page is a team directory for administrators

`/admin` SHALL be wrapped in one guard component, `AdminRoute`, which renders the loading page while the session is loading, redirects a non-administrator (`canAdministerTeams` false) with one `<Navigate to="/" replace>`, and otherwise renders the page; it is the only place that decision is made. `/admin` SHALL render, outside the shared navigation layout (no element with role `navigation` and no `nav`), the heading "Team directory" (and `document.title` "Team directory", containing no team name), the line "Manage team memberships, roles and engineering manager associations.", the teams from `GET /api/v1/admin/teams`, and sign out through the existing `SignOutButton`. Each row SHALL show: the team name as text linking to `/team/<teamId>` (the only kind of `href` the page may contain; the client builds it from `teamId` only); the member count; an engineering manager indicator, which is "No EM linked" for 0, "1 EM" for 1 and "{n} EMs" for n ≥ 2, with no warning styling for any value; and the text "Deactivated" where `deactivated` is true. The page SHALL NOT show a creation date or any date. The client SHALL build a link only when `teamId` is a UUID, as `/team/${encodeURIComponent(teamId)}`; a row whose `teamId` is not a UUID SHALL render without a link. Unicode bidi and invisible formatting characters (U+061C, U+200B to U+200F, U+202A to U+202E, U+2060, U+2066 to U+2069, U+FEFF) SHALL be removed from a team name for display only (the stored name is unchanged and the strip is not applied elsewhere). No team name SHALL appear in `document.title`, an `aria-label` built by concatenation, or any error text. A deactivated team's link SHALL work like any other. A case-insensitive scan of the rendered text and `document.title` SHALL find none of "dashboard", "overview" or "reports". `/team/:id` is the single entry to the existing membership, role and engineering manager association functions; default topics is deliberately not linked.

The page SHALL render no team data until the endpoint returns `200`. The page SHALL NOT render or link to any session, trend, vote or action-item route, to `/team/:id/em/*`, to a join-link control, or to default topics. Its rendered text SHALL match none of `/join link/i`, `/start (a|your) (first )?session/i`, `/facilitat/i`, `/ask your/i`, `/join (a|the|your) team/i`, with one exact carve-out: the empty-state sentence below may contain "facilitator" and "starts their first session".

Failure and destination rules:
- **Loading:** the text "Loading teams…" is shown.
- **500, network error, or no response in 10 seconds** (client abort, which also aborts on unmount): the text "Teams could not be loaded. Try again." and a "Try again" button, disabled while a request is in flight, that re-issues the same request. No team data, no participant copy, no redirect to `/no-team`.
- **401:** the existing `AuthContext` sign-in redirect applies.
- **403 (stale flag, for example an administrator demoted mid-session):** the page calls `AuthContext.refreshSession()` once per mount (not once per click of "Try again"). `refreshSession` SHALL return `Promise<AuthSession | null>`, SHALL set the context session to the fresh value, and SHALL return `null` on a network error, a non-OK response or a 401 (the 401 keeps its existing sign-in redirect); existing callers that ignore the result are unaffected. The page SHALL decide from the returned value, not from the stale `session` of its own closure: if it is `null` or still has `canAdministerTeams: true`, the page shows the 500 error text and does not redirect again (no loop); otherwise it navigates with `replace` to `resolveLanding` of the returned session, so the user reaches a real destination, not a blank page, and `/` cannot bounce them back to `/admin`. A 403 body SHALL NOT be rendered.

The empty-state copy "No teams yet. Teams appear here once a facilitator starts their first session." is true only because there is no administrator team-create path (proposal non-goal); the two change together.

#### Scenario: Directory rows
- **WHEN** the endpoint returns teams including one with `engineeringManagerCount` 0, one with 1, one with 3 and one deactivated
- **THEN** the rows show "No EM linked", "1 EM", "3 EMs" and "Deactivated" respectively, each with a link to `/team/<its id>`, and no date is rendered

#### Scenario: Links are an allow-list
- **WHEN** the page is rendered with teams
- **THEN** every `href` in the DOM matches `^/team/[0-9a-f-]{36}$`, and no `href` or control matches session, trend, vote, action-item, `/em/`, join or topics routes

#### Scenario: Empty state
- **WHEN** the endpoint returns `{ "teams": [] }`
- **THEN** the page shows the heading, the exact empty-state sentence and sign out, and nothing else matching the forbidden-text patterns

#### Scenario: Loading and failure
- **WHEN** the request is pending, answers 500, or gets no answer in 10 seconds
- **THEN** the text above is shown; "Try again" re-requests the endpoint; no `/no-team` is rendered or navigated to

#### Scenario: Stale flag
- **WHEN** the endpoint answers 403 and a fresh `/auth/session` returns `canAdministerTeams: false` for a facilitator with no membership
- **THEN** the router location becomes `/sessions/new`; for an engineer with no membership it becomes `/no-team`; no team name was rendered at any commit

#### Scenario: Demoted administrator does not loop
- **WHEN** an administrator is demoted to engineer mid-session, `/admin` answers 403, and `refreshSession()` returns the fresh session
- **THEN** exactly one `/auth/session` refetch occurs, the context session is updated, the final location is `/no-team` (engineer) or `/sessions/new` (facilitator), never `/admin`, and no second redirect occurs

#### Scenario: Refresh fails or still says admin
- **WHEN** the 403 refetch fails, or returns `canAdministerTeams: true`
- **THEN** the page shows "Teams could not be loaded. Try again." and does not redirect

#### Scenario: Unauthenticated
- **WHEN** the endpoint answers 401
- **THEN** the existing sign-in redirect happens and no team name was rendered

#### Scenario: Non-admin visits `/admin`
- **WHEN** a non-admin navigates to `/admin`
- **THEN** no admin copy or team name is rendered at any commit (including the session-loading window), and the final URL equals the same user's `/` destination (matrix)

#### Scenario: Bidi override in a name
- **WHEN** a team name contains U+202E
- **THEN** the rendered text contains no bidi control character, and the stored name is unchanged

#### Scenario: Non-UUID team id
- **WHEN** an element's `teamId` is `../../x?y#z`
- **THEN** the row renders without a link and no `href` outside `^/team/[0-9a-f-]{36}$` exists

#### Scenario: Hostile team name
- **WHEN** a team name is 500 characters long, and another is `<img src=x onerror=alert(1)>`
- **THEN** the name element has `overflow-wrap: anywhere` (or equivalent) so it does not overflow a 320px-wide container, and the markup string appears as literal text with no `img` element in the DOM

### Requirement: `TeamPage` offers administrators a way back and no facilitation or Topics entry

`TeamPage` SHALL show an "Admin" link to `/admin` only when `canAdministerTeams` is true, and only in the `TeamPage` component itself (not in `/team/:id/session/*`, reveal or facilitator-control views, and not for any other role). Define `isMember = session.teamMemberships.some(m => m.teamId === teamId)`, `showTopicsLink = isMember || !canAdministerTeams` and `showSessionMembers = isMember || !canAdministerTeams` (the same predicate gates the session-derived "Members" list). An administrator who is not a member of the viewed team (`!isMember`) SHALL see no "Facilitate another team" block (it renders only when `canFacilitateSessions` is true, which an administrator never has; it is not separately gated on `isMember`), no "Topics" link and no session-derived "Members" list (that list shows the viewer's own memberships, not the team's), and SHALL still see the membership, role and engineering manager controls (`MemberManagement`, which shows the team name from the API). An administrator who is a member of team A sees the Topics link on A and not on a team B they do not belong to; every non-admin sees it as before. Hiding the Topics link is not an access control; the Topics screen's server authorization (TOPIC-002 admits administrators, #208) is unchanged. Neither `/admin` nor `/team/:id` viewed as a non-member administrator SHALL issue any request to `/topics` (TOPIC-001). An administrator viewing `/team/:id` SHALL leave no member-visible trace, defined as: no notification, no presence entry and no realtime broadcast, and no `audit_log` rows other than those the existing endpoints already write for an administrator (today `admin.membership_list_accessed` on the members read, plus any row `GET /teams/:id` already writes), none of which is member-visible. Task 0.2 records the exact set as the baseline. Each directory load writes one `admin.teams_listed` row (see `admin-team-directory`) and each click-through the existing per-team rows; this is intended and SHALL NOT be removed to satisfy a row count.

#### Scenario: Admin link visibility
- **WHEN** `TeamPage` renders for each of the five roles, as a member of the team
- **THEN** the "Admin" link is present only for `application_admin`

#### Scenario: Non-member administrator
- **WHEN** a non-member administrator views `/team/:id`
- **THEN** there is no Facilitate block and no Topics link, and the membership, role and EM controls are present

#### Scenario: Member administrator and members keep Topics
- **WHEN** a member administrator views their own team, and a non-admin member views `TeamPage`
- **THEN** the Topics link and the session-derived "Members" list are present for both

#### Scenario: Member administrator on another team
- **WHEN** an administrator who is a member of team A views `/team/B`
- **THEN** the Topics link and the session-derived "Members" list are absent, and the Admin link is present

#### Scenario: No topics request
- **WHEN** a non-member administrator loads `/admin` and then `/team/:id`
- **THEN** no request to a `/topics` URL is made

#### Scenario: No trace
- **WHEN** a non-member administrator loads `/team/:id` and its member list
- **THEN** the `audit_log` rows written are exactly the baseline set recorded from the unmodified code (operations and counts), and no notification, presence entry or realtime message is sent

#### Scenario: Member-management endpoints carry no session content
- **WHEN** a non-member administrator calls `GET /teams/:id`, `GET .../members`, `PATCH .../members/:userId/role` and `POST .../managers`
- **THEN** each is admitted only as its documented rules allow, and no response body contains votes, trend data or action items
