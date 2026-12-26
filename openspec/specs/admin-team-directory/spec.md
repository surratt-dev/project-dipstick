# admin-team-directory

## Purpose

Defines `GET /api/v1/admin/teams`, the administrator-only, metadata-only team list (five fixed keys) that backs the `/admin` landing page, including its live role check, ordering, template-team exclusion and audit rows.

## Requirements

### Requirement: Only an application administrator can list the teams

`GET /api/v1/admin/teams` SHALL answer an unauthenticated caller `401` with the session-expired envelope that the global `authMiddleware` `onRequest` hook produces (the route SHALL NOT add its own 401 path). For an authenticated caller it SHALL read `users.global_role` live from the database on every call (never from the session store, the Redis blob or any cache), decide with the existing `isApplicationAdmin` helper, and answer `403` with the standard error envelope (`category: "forbidden"`) and the error code `ADMIN_AREA_ONLY` unless the role is `application_admin`. It SHALL NOT use `DEFAULT_MAINTENANCE_ADMIN_ONLY`. `applyTimingFloor` SHALL run on every return made by the route handler (`200`, `403` and `500`; it equalizes the paths for consistency and is not a secrecy control, so a slow `200` for a large list is not a defect); the `401` is returned by the middleware before the handler and is out of this scope, as for `admin-default-topics.ts`. The check order SHALL be that of `admin-default-topics.ts`: authentication, live role read, then the work.

**Existence disclosure (decided, B1).** The route's existence is not a secret: the `/api/v1/admin/` prefix already answers `403` for non-admins through `admin-default-topics.ts`, and an authenticated caller to an unknown path under it gets Fastify's default `404` (no custom not-found handler exists). This change SHALL NOT add a custom not-found handler and SHALL NOT answer non-admins `404` on this route. "No existence disclosure" therefore means exactly this: a non-admin and an anonymous caller learn nothing about which teams exist, how many, their names, members or content. The `403` body SHALL be byte-identical for every non-admin caller except `correlationId`, whatever the database holds. The anonymous `401` SHALL equal the `401` an unknown `/api/v1/admin/*` path gives an anonymous caller (same status, same `category`, same message; only `correlationId` differs), because the global hook runs before routing. This amends issue #202 acceptance item 3 and the UC-01 wording ("a clear error, not a disclosure of existence or content") is met by the clear `403` and the absence of any team data.

#### Scenario: Non-admin roles are refused
- **WHEN** a user with each of `engineering_manager`, `facilitator`, `senior_engineer` and the default (no mapped) role calls the endpoint
- **THEN** each response is `403`, `error.code` is `ADMIN_AREA_ONLY`, the envelope matches the standard shape, and the body contains no team name, id or count

#### Scenario: Anonymous caller
- **WHEN** an unauthenticated caller calls the endpoint and, separately, an unknown `/api/v1/admin/zzz`
- **THEN** both responses are `401` with the same `category` and message

#### Scenario: Refusal body does not vary with data
- **WHEN** a facilitator calls the endpoint against a database with zero teams and against one with 500 teams
- **THEN** the two `403` bodies are equal once `correlationId` is removed

#### Scenario: Valid session, missing user row
- **WHEN** a session is valid but its `users` row no longer exists
- **THEN** the response is the same `403 ADMIN_AREA_ONLY` as for any non-admin, not a `500`

#### Scenario: Refusal headers do not vary with data
- **WHEN** a non-admin calls the endpoint against zero teams and against 500 teams
- **THEN** the two responses carry the same headers (except per-request values such as date and correlation id)

#### Scenario: Server error is generic
- **WHEN** the list query is forced to fail for an administrator
- **THEN** the response is `500` with the standard generic envelope, carrying no SQL, driver text, table name or count, and the same shape whatever the database holds

#### Scenario: Not cacheable
- **WHEN** the route answers `200`, `403` or `500`
- **THEN** each response carries `Cache-Control: no-store`

#### Scenario: Role is read live
- **WHEN** a session is open, one call returns `200` for an administrator, the test then sets that user's `users.global_role` to `facilitator` directly in the database, and the same session calls again
- **THEN** the second call is `403` with no new sign-in

#### Scenario: Timing floor
- **WHEN** the route returns `200` and `403`
- **THEN** `applyTimingFloor` was called exactly once on each path, with the handler's start time

### Requirement: The directory returns team metadata and nothing else

On success the endpoint SHALL answer `200` with `{ "teams": [...] }`. Each element SHALL have exactly the five keys `teamId` (UUID string), `name` (string), `memberCount` (integer ≥ 0), `engineeringManagerCount` (integer ≥ 0) and `deactivated` (boolean), and no other key (in particular no creation timestamp: team names are unique by migration 12, so there is no same-name case to disambiguate). `memberCount` SHALL count `team_memberships` rows with `removed_at IS NULL` of any role, including the engineering manager and including an administrator who is a member. Facilitators are not a membership role (`membership_role` has only `participant` and `engineering_manager`), so no count reveals who facilitates. `engineeringManagerCount` SHALL count rows with `role = 'engineering_manager'` and `removed_at IS NULL`; it does not inspect `users.global_role`. `deactivated` SHALL be a boolean derived from `teams.deactivated_at`; the timestamp SHALL NOT be returned. The response MUST NOT contain session counts, last-session dates, vote, trend or action-item data, per-user identity, or facilitator identity. Each element SHALL be built field by field from named columns (no `SELECT *`, no row spread), so a new `teams` column cannot appear in it. The list handler SHALL issue exactly one SQL statement for the list (the role read and the audit insert excluded), asserted by a statement-count test, and no per-team query. The template id SHALL be passed to the query as a bind parameter.

**Contract change control.** The exact-key test lives in `packages/backend/src/__tests__/admin-teams.test.ts` and uses `toEqual`; a type-level test in `packages/shared` fails the build if `AdminTeamSummary` gains or loses a key. The key set was reduced from six to five keys after Executive review (`createdAt` removed); that reduction is recorded in the proposal and needs Champion and Executive acknowledgement. Changing the key set again requires a new OpenSpec proposal approved by the Internal Champion and the Executive Stakeholder. A request for session counts, last-session dates or any session-derived field is refused by default.

#### Scenario: Exact key set
- **WHEN** the endpoint returns one or more teams
- **THEN** each element `toEqual`s an object with exactly the five keys, with the types above

#### Scenario: Counts
- **WHEN** a team has three active members, one of them an engineering manager, and one removed member
- **THEN** `memberCount` is 3 and `engineeringManagerCount` is 1

#### Scenario: Removed engineering manager
- **WHEN** a team's only engineering manager row has `removed_at` set
- **THEN** `engineeringManagerCount` is 0 and that user is not in `memberCount`

#### Scenario: Only removed members
- **WHEN** every membership of a team has `removed_at` set
- **THEN** `memberCount` is 0 and `engineeringManagerCount` is 0

#### Scenario: An administrator who is a member
- **WHEN** an application administrator holds an active membership in a team
- **THEN** that membership counts in `memberCount` like any other (decision recorded: the count is administrative metadata and reveals no more than the membership list the administrator may already read)

#### Scenario: One statement
- **WHEN** the list is requested with 50 teams
- **THEN** exactly one SQL statement is issued for the list

### Requirement: Ordering, template exclusion and deactivated teams

Teams SHALL be sorted by `ORDER BY lower(name) COLLATE "C", id`: lower-cased name in byte order (so leading whitespace sorts first and non-ASCII sorts after ASCII), then `id`. The sentinel template team SHALL be excluded in the query's `WHERE` clause by comparing `id` to `DEFAULT_TOPICS_TEAM_ID` (the constant, never a literal and never by name), so no count or field of any real team is affected. Deactivated teams SHALL appear in normal name order with `deactivated: true`. Today no production code writes `deactivated_at`, so `deactivated` is always `false` outside tests; tests seed it with SQL and the flag SHALL NOT be treated as live product behaviour. The list SHALL be unpaginated. With no teams, or with only the template team, the response SHALL be `200 { "teams": [] }`.

#### Scenario: Template team excluded
- **WHEN** the template team row exists
- **THEN** it is absent from the response

#### Scenario: Exclusion is by id, as a bind parameter
- **WHEN** the list query is inspected
- **THEN** the template exclusion compares `id` to a bind parameter carrying `DEFAULT_TOPICS_TEAM_ID`, with no id literal and no name comparison in the SQL text (a real team cannot share the template's name: `teams_name_unique_normalized`)

#### Scenario: Deactivated team present
- **WHEN** a team has `deactivated_at` set
- **THEN** it is listed in name order with `deactivated: true` and no timestamp

#### Scenario: Order
- **WHEN** teams are named "beta", "Alpha", " zeta" and "Émile"
- **THEN** they are ordered " zeta", "Alpha", "beta", "Émile" (lower-cased name in byte order; leading space first, non-ASCII last). The `, id` tie-break is defensive only: two names with equal lower-cased names cannot coexist (`teams_name_unique_normalized`)

#### Scenario: Empty database
- **WHEN** there are no teams, and separately only the template team exists
- **THEN** each response is `200` with `{ "teams": [] }`

### Requirement: Refusals are audited fail-open and bounded; successful reads are audited metadata-only

A `403` from this endpoint SHALL write one denial row through the existing denial-audit seam (`recordMaintenanceDenial` in `auth/default-maintenance-denial-audit.ts`, which already reuses the shared limiter `admitDenialAudit` and `writeFailOpenTopicAuditRow`). The seam SHALL be extended in place by giving `family`, `operation` and `reason` optional parameters whose defaults are today's default-topics values; no new module and no new limiter SHALL be added. For this endpoint the row has operation `admin.teams_list_denied`, reason `ADMIN_AREA_ONLY`, `team_id` null, and metadata holding only `endpoint` (`GET /api/v1/admin/teams`), `http_status` 403, `reason` and `correlation_id`. The `family`, `operation` and `reason` parameters SHALL come only from call-site constants and the `endpoint` SHALL be built from the route template, never from `request.url`. Every previously hard-coded use (the row, the emitted event and both `topic.denial_audit_suppressed` family fields) SHALL use the parameters, and `audit-logger.ts` `AuditEventName` SHALL include `admin.teams_list_denied` and `admin.teams_listed`. The row is fail-open (a failed write never changes the `403`) and bounded per actor by `DENIAL_AUDIT_LIMIT` (10 per window); the bound is per actor and shared with the default-topics family. The 11th denial in one window SHALL write no row and SHALL emit the log-only event `topic.denial_audit_suppressed` with `family: "/api/v1/admin/teams"` (the event name is kept as is; renaming it would break existing log consumers). A successful list read SHALL write exactly one durable `audit_log` row and emit the matching event, with operation `admin.teams_listed`, `actor_global_role` `application_admin`, `team_id` null and metadata exactly `{ "team_count": <integer> }` (no team id, no name). The insert is a plain awaited `INSERT` after the list query and before the timing floor and the send, one row per request, never deduplicated, and **fail-closed**: if it fails, the response is a generic `500` with no team data (as for `admin.membership_list_accessed` and `admin.topic_config_accessed`). The change SHALL add no `audit_log` reader; the `audit-log-reader` inventory test stays unchanged.

#### Scenario: Denial row
- **WHEN** a facilitator is refused once
- **THEN** exactly one `audit_log` row exists with operation `admin.teams_list_denied`, `team_id` null and exactly the four metadata keys

#### Scenario: Bound
- **WHEN** one actor is refused 11 times in one window
- **THEN** 10 rows exist, the 11th writes none, and one `topic.denial_audit_suppressed` event with family `/api/v1/admin/teams` is logged

#### Scenario: Fail-open
- **WHEN** the denial audit write is forced to fail
- **THEN** the response is still `403` with the same body

#### Scenario: Default-topics behaviour unchanged
- **WHEN** the existing default-topics denial tests run after the seam change
- **THEN** they pass unmodified

#### Scenario: Hostile query string never reaches the row
- **WHEN** a non-admin calls `GET /api/v1/admin/teams?x=<script>` with a 2,000-character query value
- **THEN** the denial row's metadata contains neither the query string nor any request-derived value beyond the route template

#### Scenario: Defaults unchanged
- **WHEN** `recordMaintenanceDenial` is called without the new parameters
- **THEN** the row, event and suppression events are exactly those of the default-topics family

#### Scenario: Success is audited, metadata only
- **WHEN** an administrator reads a list of N teams
- **THEN** exactly one `audit_log` row exists with operation `admin.teams_listed`, `team_id` null and metadata exactly `{ "team_count": N }`

#### Scenario: Audit failure fails closed
- **WHEN** the `admin.teams_listed` insert is forced to fail
- **THEN** the response is a generic `500` and no team data is returned
