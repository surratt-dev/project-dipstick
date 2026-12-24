# default-topic-provisioning

## Purpose

Defines the mechanism that copies the canonical default topic set — the `topics` rows belonging to the sentinel `__default_topics__` system team (`team_id = '00000000-0000-0000-0000-000000000001'`) where `is_default = true` AND `status = 'active'` — into a newly created team's own `topics` rows at team-creation time (see `session-creation`'s `POST /api/v1/teams` requirement). The copy is a real, independent row per topic, not a reference, so a later edit to either the canonical defaults or a team's own topic configuration never retroactively affects the other. This capability owns only the copy mechanism; it has a hard runtime dependency on the sentinel team's `topics` rows being correct, but no dependency on how they became correct — that correctness is the responsibility of the seed data that populates the sentinel team, tracked separately. Whether a team's copied topic configuration is customizable ("locked" until the team's first session completes) is a derived state owned by topic-customization enforcement, not a column this capability writes.

## Requirements

### Requirement: Default topic set is copied into a newly created team's own topics rows

When a new team is created, the application SHALL copy the canonical default topic set into new `topics` rows owned by the new team. The canonical default topic set is the `topics` rows belonging to the sentinel `__default_topics__` system team (`team_id = '00000000-0000-0000-0000-000000000001'`) where `is_default = true` AND `status = 'active'`. A template row whose `status` is not `active` SHALL never be copied (BRD 6.4, FR-8.1, FR-8.6). Each copied row SHALL carry the new team's own `team_id`, its own generated `id`, `status = 'active'`, and the source row's `name`, `prompt`, `vote_type`, `is_default`, and `first_session_description`, unmodified; the annotation columns SHALL remain unset. The copied rows' `display_order` SHALL be numbered 1 to n with no gaps or duplicates, in canonical order (template `display_order` ascending, ties broken by source `id` ascending). The new team has no other topic rows before the copy. This copy SHALL occur in the same database transaction as the team's creation. The copy SHALL be a real, independent row per topic, so that a later edit to either the canonical defaults or the new team's own topic configuration never affects the other. An archived default on the template is valid state and is the way to retire a default for new teams; it is never copied (`default-topic-maintenance`, #216).

#### Scenario: New team receives its own copy of every active default topic
- **WHEN** a new team is created
- **THEN** for every `topics` row where `team_id = '00000000-0000-0000-0000-000000000001'`, `is_default = true` and `status = 'active'`, a corresponding new `topics` row is created with the new team's `team_id`, a new `id`, `status = 'active'`, and the same `name`, `prompt`, `vote_type`, `is_default = true`, and `first_session_description`
- **AND** the annotation columns of every copied row are unset

#### Scenario: An archived template default is not copied
- **GIVEN** the template has an active default X and an archived default Y
- **WHEN** a new team is created
- **THEN** the new team has X as an active topic and has no topic named Y in any status

#### Scenario: Copied topics preserve canonical ordering and are numbered 1 to n
- **GIVEN** a healthy template whose active defaults sit at positions 1 to 12
- **WHEN** the default topic set is copied to a new team
- **THEN** the copied topics' `display_order` values equal the source rows' values, and the set renders in the same canonical order

#### Scenario: Gaps in template positions do not reach the new team
- **GIVEN** the template's active defaults sit at positions 1, 3 and 7
- **WHEN** a new team is created
- **THEN** the new team's active topics sit at positions 1, 2 and 3, in the template's order

#### Scenario: An archived and an active template default at one position do not fail creation
- **GIVEN** the template has an archived default P1 and an active default P1 at the same `display_order`
- **WHEN** a new team is created
- **THEN** the response is 201, the new team has exactly one topic at position 1, and it is the active one

#### Scenario: Duplicate active template positions do not fail creation
- **GIVEN** a test transaction that drops the partial unique index `topics_team_active_order` and always rolls back, and a source team holding two active defaults at one position
- **WHEN** the copy (`copyCanonicalDefaults`) is run for a new team, with the source team supplied through its test-only `sourceTeamId` seam (the route never passes it)
- **THEN** the new team's positions are 1 to n with no duplicate, and the two rows are ordered by source `id`
- **AND** this scenario is a required automated test at the copy-function level, not a route-level test: the dropped-index state cannot be reached through `POST /api/v1/teams` inside a rolled-back transaction, and the route is covered by the gap and archived/active-collision scenarios

#### Scenario: Single active default
- **GIVEN** the template has exactly one active default
- **WHEN** a new team is created
- **THEN** the new team has one active topic at position 1 and its first session is startable

#### Scenario: Active and archived template defaults of one name
- **GIVEN** the template has an active and an archived default with the same name
- **WHEN** a new team is created
- **THEN** only the active one is copied, once

#### Scenario: A null first-session description stays null
- **GIVEN** a template default whose `first_session_description` is NULL
- **WHEN** a new team is created
- **THEN** the copied row's `first_session_description` is NULL

#### Scenario: Every copied column equals the template's
- **WHEN** a new team is created
- **THEN** for each copied row `name`, `prompt`, `vote_type`, `is_default` and `first_session_description` equal the template row's, and no annotation column is set

#### Scenario: The first session's snapshot follows the copy
- **WHEN** a new team is created
- **THEN** the first session's topic snapshot is taken after the copy in the same transaction, and the session's topic names and positions, in order, equal the team's (generated ids are not compared)
- **AND** the first session starts with at least one topic

#### Scenario: A healthy template's creation response is unchanged
- **GIVEN** the healthy twelve-topic template
- **WHEN** a new team is created
- **THEN** the HTTP status, the response body shape, and the response values (excluding generated ids and timestamps) equal those produced before this change

#### Scenario: Editing a team's copied topics does not affect the canonical defaults or any other team
- **WHEN** a team's copied topic configuration is later modified (e.g., a topic is removed or annotated, once customization is unlocked)
- **THEN** the sentinel `__default_topics__` team's source rows are unchanged
- **AND** no other team's copied topic configuration is affected

#### Scenario: A later change to the canonical defaults does not retroactively affect an already-created team
- **WHEN** the sentinel `__default_topics__` team's source rows change in a future application version
- **THEN** teams that were created before that change retain the topic configuration they were originally assigned

#### Scenario: Topic-copy failure prevents team creation from completing
- **WHEN** the default-topic copy step fails during team creation
- **THEN** the team-creation transaction rolls back
- **AND** no team record exists without a topic configuration, and no membership, topic, session or audit row from that request persists

---

### Requirement: A new team's topic configuration carries no separate "locked" column

The topic-provisioning mechanism SHALL NOT write or maintain a dedicated "locked" flag on the `topics` table or elsewhere. Whether a team's topic configuration is customizable is determined entirely by whether the team has a completed session on record — an evaluation owned by topic-customization enforcement, not by this provisioning step.

#### Scenario: No lock column is written at provisioning time
- **WHEN** a new team's default topics are provisioned
- **THEN** no column or record anywhere in the schema is set to represent "this team's topics are locked" as a stored value
- **AND** the team's copied topics are otherwise complete and correctly ordered

### Requirement: The template team is never written through a team-scoped topic-write endpoint

The sentinel `__default_topics__` template team (`team_id = DEFAULT_TOPICS_TEAM_ID = '00000000-0000-0000-0000-000000000001'`) SHALL NOT be modified through any team-scoped topic-write endpoint. This is a structural property of the template. It SHALL NOT depend on the template's customization-lock state, on whether any session exists for the template, or on what `team_memberships` contains for it.

**Scope.** The rule covers every endpoint that creates, updates, archives, restores, reorders or annotates a `topics` row for a `:teamId` path parameter. Today these are TOPIC-003 (`POST /api/v1/teams/:teamId/topics`), TOPIC-004 (`DELETE /api/v1/teams/:teamId/topics/:topicId`), TOPIC-005 (`POST /api/v1/teams/:teamId/topics/:topicId/restore`), TOPIC-006 (`PUT /api/v1/teams/:teamId/topics/order`) and TOPIC-007 (`PUT /api/v1/teams/:teamId/topics/:topicId/annotation`). Any endpoint added later that writes `topics` for a `:teamId` SHALL fall under the same rule, wherever its path is. Read endpoints (TOPIC-001, TOPIC-002, and `GET /api/v1/teams/:teamId/topics/all`) are out of scope. They SHALL continue to serve the template's rows, as FR-8.6 requires.

**Position in the check order.** On each in-scope endpoint, the template check SHALL run after the non-canonical `teamId` rejection, after identity/role authorization, and after team existence. It SHALL run before the customization lock and before every endpoint-specific check. A caller who fails authorization SHALL still receive that endpoint's `403`. In particular, an `application_admin` calling TOPIC-007 against the template SHALL still receive `403` (FR-8.7). The customization lock SHALL NOT be evaluated for the template on these endpoints.

**Response (per-endpoint parity).** A rejected request SHALL receive the same response that **the same endpoint** returns for a canonical-format `teamId` that matches no team, for a caller with the same role:
- the same status (`404 Not Found`);
- the same body, field for field, except `correlationId`: `{ error: { category: "not_found", code: "TEAM_NOT_FOUND", message: "Team not found.", correlationId } }`;
- the same set of response header names, each with the same value, except `date`;
- `applyTimingFloor` applied before the response is sent.

The guard SHALL NOT add, remove or change any header. If an endpoint sends `Cache-Control: no-store` on its missing-team `404` (today TOPIC-006 and TOPIC-007), the template `404` carries it as well. If it does not (today TOPIC-003, TOPIC-004 and TOPIC-005), the template `404` does not either. The response SHALL NOT include any field, header or message that tells the caller the team is the template.

**Accepted difference from a missing team.** One observable difference is accepted on purpose: if the audit insert takes longer than the timing floor, the template response can arrive later than the missing-team response. No other difference is permitted. (A former accepted difference, `403 FACILITATOR_IS_TEAM_MEMBER` for a facilitator holding an active template membership, is retired: no active `team_memberships` row on the template can exist; see "The template team is never a session, membership or join-link subject".)

**Audit.** Each rejected request SHALL attempt to write exactly one `audit_log` row before the response is sent, inside the timing floor. The row SHALL have:
- `operation = 'topic.write_denied_template'`
- `actor_user_id`, `actor_global_role`, `actor_ip`
- `team_id = DEFAULT_TOPICS_TEAM_ID`
- `metadata` containing only `endpoint` and `attempted_operation`

`metadata.endpoint` SHALL be the method-plus-path-template string already used by `topic.write_denied_locked` for that endpoint (for example `"DELETE /api/v1/teams/:teamId/topics/:topicId"`), never a TOPIC-00x label. `metadata.attempted_operation` SHALL be:
- `topic.custom_added` for TOPIC-003
- `topic.archived` for TOPIC-004
- `topic.restored` for TOPIC-005
- `topic.reordered` for TOPIC-006
- `topic.annotation_updated` for TOPIC-007

The metadata SHALL NOT contain a `topicId`, the request body, a topic name, an order payload, or annotation text.

A structured audit event named `topic.write_denied_template` SHALL be emitted through `emitAuditEvent` for every rejected request, whether or not the insert succeeded. It SHALL carry the row's fields (actor user id, actor global role, actor IP, team id, endpoint, attempted operation), plus the response's `correlationId` and whether the row was written. The `correlationId` SHALL NOT be added to the row's `metadata`. The row is intended for incident review. It SHALL NOT be shown to facilitators, and it SHALL NOT trigger an alert. No `topic.write_denied_locked` row and no success-operation row (`topic.custom_added`, `topic.archived`, `topic.restored`, `topic.reordered`, `topic.annotation_updated`) SHALL be written for a rejected request. No `topic.write_denied_template` row SHALL be written for a request that is rejected before the template step (a non-canonical `teamId`, a `403`, or a missing team).

**Audit failure.** If the `topic.write_denied_template` insert throws, the handler SHALL catch the error, log it at error level with the stable marker field `audit_write_failed: true`, the operation name, the `correlationId`, and the database error's code and message only (not the raw error object, its `detail` or its parameters, and never the request body), and still send the `404` described under **Response**. A failed audit write SHALL NOT produce a `500` on this path and SHALL NOT change the status, body or headers of the response. This differs on purpose from the lock-denial path, which this requirement does not change.

**No write.** A rejected request SHALL leave every `topics` row of the template unchanged.

**Structural coverage.** An automated test SHALL enumerate the application's registered routes from the Fastify instance itself, never from a hand-written list of known routes. It SHALL select every route whose methods include `POST`, `PUT`, `PATCH`, `DELETE` or a wildcard, and whose path matches `/api/teams/:<any parameter name>/topics` or `/api/v<N>/teams/:<any parameter name>/topics` (versioned or unversioned, matching the existing unversioned join-links convention) followed by `/` or the end of the path, together with an explicit extra list of in-scope routes outside that prefix. The extra list is empty today. The author of any `topics`-writing route outside the prefix SHALL add it to the extra list in the same change. There SHALL be no exemption list. Excluding an in-scope route from the test requires a change to this requirement. For each selected route, the test SHALL send one request built deterministically:
- the caller is a standing facilitator with no team membership;
- the first path parameter is `DEFAULT_TOPICS_TEAM_ID`, whatever it is named;
- every other path parameter is the fixed canonical UUID `ffffffff-ffff-4fff-bfff-ffffffffffff`;
- the body is `{}`.

The test SHALL assert `404` with `error.code: "TEAM_NOT_FOUND"` and exactly one `topic.write_denied_template` row for that request. Its result SHALL NOT depend on the template's customization-lock state. It SHALL assert after every request that every template `topics` row, in every status, is unchanged from a snapshot taken before the first request, and SHALL restore the template in a `finally` by updating the snapshot's rows by id and deleting only added `is_default = false` rows that are not in the snapshot (so it never removes another test file's fixture rows).

This test is how the "SHALL NOT be relaxed" clause below is enforced.

**FR-8.1 boundary.** The team-scoped topic-write endpoints are not the Application Administrator maintenance path that FR-8.1 refers to. The dedicated maintenance path is the separate `/api/v1/admin/default-topics` endpoint family with its own authorization and audit (capability `admin-default-topic-maintenance`, #216); the default set can therefore be maintained without a migration, API only. This guard is not relaxed to serve it.

#### Scenario: Each topic-write endpoint answers the template exactly as it answers a missing team (tested in both lock states)
- **GIVEN** one of TOPIC-003 to TOPIC-007, and an authorized caller for that endpoint (a standing facilitator with no membership for all five, or an `application_admin` for TOPIC-003 to TOPIC-006)
- **WHEN** the caller sends the same request once with `teamId = DEFAULT_TOPICS_TEAM_ID` and once with a canonical-format `teamId` that matches no team, first with the shared lock-check function reporting the template locked and again with it reporting the template unlocked (a test substitution, because no template `sessions` row can be created)
- **THEN** in every case the two responses have the same status (`404`), the same body except `correlationId` (`error.category: "not_found"`, `error.code: "TEAM_NOT_FOUND"`, `error.message: "Team not found."`), and the same header names and values except `date`
- **AND** exactly one `topic.write_denied_template` row is written for the template request, with `metadata` equal to `{ endpoint: <that endpoint's method-plus-path string>, attempted_operation: <that endpoint's mapped operation> }` and no other keys
- **AND** no `topic.write_denied_locked` row and no success-operation row is written for either request
- **AND** no audit row of any kind is written for the missing-team request

#### Scenario: A failed audit insert does not change the response
- **GIVEN** the `topic.write_denied_template` insert throws
- **WHEN** an authorized caller sends any in-scope request with `teamId = DEFAULT_TOPICS_TEAM_ID`
- **THEN** the response is the same `404 TEAM_NOT_FOUND` response, with the same headers, that the endpoint sends for a missing team, and not `500`
- **AND** the failure is logged at error level with `audit_write_failed: true`, without the raw database error object
- **AND** the `topic.write_denied_template` structured event is still emitted with the actor, actor role, actor IP, endpoint, attempted operation and the response's `correlationId`
- **AND** the customization lock is not evaluated

#### Scenario: Authorization failures against the template still return 403
- **WHEN** a caller whose `global_role` is neither `facilitator` nor `application_admin` sends a request to any in-scope endpoint for the template
- **THEN** the response is `403 Forbidden` with `error.code: "NOT_A_FACILITATOR"`
- **AND** no `topic.write_denied_template` row is written

#### Scenario: An administrator annotating the template receives 403
- **WHEN** an `application_admin` sends `PUT /api/v1/teams/:teamId/topics/:topicId/annotation` with `teamId = DEFAULT_TOPICS_TEAM_ID`
- **THEN** the response is `403 Forbidden`, as for any team (FR-8.7)
- **AND** no `topic.write_denied_template` row is written

#### Scenario: No membership rows on the template
- **GIVEN** `team_memberships` has no rows for `DEFAULT_TOPICS_TEAM_ID`
- **WHEN** a standing facilitator sends any in-scope request for the template
- **THEN** the response is `404 TEAM_NOT_FOUND`

#### Scenario: Another user holds a membership on the template
- **WHEN** any code path attempts to give another user an active `team_memberships` row on `DEFAULT_TOPICS_TEAM_ID` (an insert, or setting `removed_at = NULL`)
- **THEN** the database refuses the write, so this state cannot arise
- **AND** a standing facilitator with no membership who sends any in-scope request for the template receives `404 TEAM_NOT_FOUND`

#### Scenario: The caller holds a membership on the template
- **WHEN** any code path attempts to give the caller an active `team_memberships` row on `DEFAULT_TOPICS_TEAM_ID`
- **THEN** the database refuses the write, so this state cannot arise
- **AND** no caller can receive `403 FACILITATOR_IS_TEAM_MEMBER` from a topic-write endpoint for the template (former accepted difference #1, now retired)

#### Scenario: A non-canonical spelling of the template id follows the existing route-boundary rejection
- **WHEN** a caller sends a request whose `teamId` is the template id without hyphens, or wrapped in braces
- **THEN** the request is handled by the existing `rejectNonCanonicalTeamId` behaviour, unchanged by this requirement, before any authorization or template check runs
- **AND** no `topic.write_denied_template` row is written

#### Scenario: Reads of the template are unaffected
- **WHEN** a caller authorized for TOPIC-002 reads `GET /api/v1/teams/<DEFAULT_TOPICS_TEAM_ID>/topics`
- **THEN** the response is `200` with the same rows in the same order as before this change
- **AND WHEN** an authorized facilitator reads `GET /api/v1/teams/<DEFAULT_TOPICS_TEAM_ID>/topics/all`
- **THEN** the response is `200`, `canAddTopics` is `true` (it depends on role only), `isCustomizationLocked` is `true` and `lockReason` is `"canonical_defaults"`, whatever the template's session history
- **AND** the Topic Management screen therefore offers no write control on the template

#### Scenario: Default topics on a real team remain archivable and restorable
- **GIVEN** an unlocked non-template team with an active `is_default = true` topic
- **WHEN** an authorized facilitator archives that topic and then restores it
- **THEN** both requests return `200`
- **AND** one `topic.archived` row and one `topic.restored` row are written, and no `topic.write_denied_template` row is written

#### Scenario: Team creation copies the pre-attempt baseline
- **GIVEN** a snapshot of every template topic row in every status, keyed by `id`, is taken
- **WHEN** each of TOPIC-003 to TOPIC-007 is sent against the template with a request that would succeed on an unlocked team, each is rejected with `404`, and then `POST /api/v1/teams` is called
- **THEN** the team-creation response is `201`
- **AND** the template's own topic rows still equal the snapshot: the same ids, no added rows, and the same `name`, `prompt`, `vote_type`, `display_order`, `status`, archive fields and annotation fields
- **AND** the new team's topics equal the snapshot's `is_default = true` rows whose `status` is `active` on `name`, `prompt` and `vote_type`, numbered `display_order` 1 to n in canonical order (a healthy template's positions are unchanged), each with `status = 'active'`

#### Scenario: A newly registered topic-write route is covered
- **WHEN** the application registers a route with a `POST`, `PUT`, `PATCH`, `DELETE` or wildcard method whose path matches `/api/teams/:<any parameter name>/topics` or `/api/v<N>/teams/:<any parameter name>/topics` followed by `/` or the end of the path, or a route on the structural test's extra list
- **THEN** the structural route test sends that route the deterministic request described under **Structural coverage**
- **AND** the test fails unless the response is `404` with `error.code: "TEAM_NOT_FOUND"` and exactly one `topic.write_denied_template` row is written for that request, whatever the template's lock state

### Requirement: The template team is never a session, membership or join-link subject

The system SHALL NOT create any `sessions`, `team_memberships` or `join_links` row whose `team_id` is `DEFAULT_TOPICS_TEAM_ID`, and SHALL NOT return an existing such row to an active or usable state. The rule is structural. It SHALL NOT depend on the template's lock state, its session history or its membership rows. Topic reads (TOPIC-001, TOPIC-002) and the copy of the template into new teams (`POST /api/v1/teams`) are unaffected.

#### Scenario: A draft session cannot be created for the template
- **WHEN** a standing facilitator with no memberships sends `POST /api/v1/teams/<DEFAULT_TOPICS_TEAM_ID>/sessions/draft`
- **THEN** no `sessions` row and no `join_links` row is created for the template

#### Scenario: No membership can be created for the template
- **WHEN** an `application_admin` sends TEAM-006 for the template, or a caller redeems a join link that resolves to the template through `GET /api/join/:token` or through the join inside `GET /auth/callback`
- **THEN** no `team_memberships` row for the template is created or reactivated

#### Scenario: Team creation still copies the template
- **WHEN** a facilitator creates a new team through `POST /api/v1/teams`
- **THEN** the new team receives the template's default topics exactly as before this change

### Requirement: No configuration enables the template team as a session or membership subject

The template guard module and the eligible-teams query SHALL read no configuration value, environment variable or flag. No configuration value, environment variable, feature flag, role or administrator override SHALL enable use of the template team as the subject of a session, a membership or a join link. A facilitator practice or sandbox capability, if one is ever built, SHALL be a separately designed feature that never writes to the template or to a real team's history.

#### Scenario: An administrator has no override
- **WHEN** an `application_admin` sends any session, membership or join-link request for the template
- **THEN** the request is refused exactly as it is for any other caller who passes that endpoint's authorization
- **AND** where an administrator does not pass the endpoint's authorization (today only `POST /api/v1/teams/:teamId/sessions/draft`, which requires the `facilitator` global role), the administrator receives that endpoint's `403` and no `team.template_access_denied` row

#### Scenario: The guard reads no configuration
- **WHEN** an automated source-inspection test reads the template guard module and the eligible-teams query
- **THEN** neither imports the configuration module nor reads `process.env` or any flag, so no configuration value can change the template decision

### Requirement: FR-1.7 does not apply to the template team

FR-1.7 requires that a team with no completed session appear in the facilitator's list of available teams. The template team is not a team for FR-1.7 purposes. It SHALL NOT appear in any facilitator-facing list of teams, and its absence SHALL NOT be treated as an FR-1.7 violation.

#### Scenario: The template is absent from the picker although it has no completed session
- **WHEN** a facilitator with zero memberships requests `GET /api/v1/teams/eligible-for-session`
- **THEN** `eligibleTeams` does not contain `DEFAULT_TOPICS_TEAM_ID`
- **AND** every other non-deactivated team appears as before

### Requirement: The database refuses template rows in sessions, memberships and join links

`sessions`, `team_memberships` and `join_links` SHALL each carry a check constraint that refuses `team_id = DEFAULT_TOPICS_TEAM_ID` on every insert and update. Where a table holds no template rows, the constraint SHALL be fully validated. Where historical template rows exist, the constraint SHALL still be enforced for every new insert and update while leaving those rows in place.

#### Scenario: A fresh database validates all three constraints
- **WHEN** migrations run on an empty database (CI or a new installation)
- **THEN** all three constraints exist and are validated
- **AND** a direct `INSERT` of a template row into any of the three tables fails with SQLSTATE `23514`

#### Scenario: A database with historical template rows still enforces the constraint
- **GIVEN** a database with a completed template session and its votes
- **WHEN** migrations run
- **THEN** the migration succeeds, the completed session and its votes are unchanged except for the session's `facilitator_access_expires_at` clamp described below, and the `sessions` constraint exists but is not validated
- **AND** any new `INSERT` or `UPDATE` that sets a template `team_id` on `sessions` fails with SQLSTATE `23514`

#### Scenario: A bypassed guard fails closed and visibly
- **WHEN** a request reaches a write of a template row without being refused by the application guard
- **THEN** the database refuses the write, nothing is persisted, and the request fails with `500`
- **AND** the failure is logged with the marker `template_constraint_violation`, and the `500` is not converted into a `404`
- **AND** the `500` body does not contain the constraint name or any text ending in `_not_template_team`

#### Scenario: Other server errors keep their existing response
- **WHEN** a request fails with any error that is not a violation of a `_not_template_team` constraint
- **THEN** its response is the same as before this change

### Requirement: Existing template rows are neutralised once and preserved where terminal

Before adding the constraints, the migration SHALL revoke open template join links, soft-remove active template memberships, abandon template sessions in `draft`, `lobby`, `pre_session`, `active` or `wrap_up` (setting `abandoned_at`), and clamp each completed template session's `facilitator_access_expires_at` to no later than the migration time. Terminal sessions and votes are otherwise unchanged. Without template rows it SHALL change nothing.

#### Scenario: Open template rows are closed and terminal history is kept
- **GIVEN** a template join link that is not revoked, an active template membership, a template session in `lobby` and a completed template session with votes
- **WHEN** the migration runs
- **THEN** the link has `revoked_at` set, the membership has `removed_at` set, the `lobby` session is `abandoned` with `abandoned_at` set, and the completed session and its votes are unchanged apart from `facilitator_access_expires_at`

#### Scenario: A recently completed template session no longer grants its facilitator access
- **GIVEN** a completed template session whose `facilitator_access_expires_at` is tomorrow
- **WHEN** the migration runs
- **THEN** that session's `facilitator_access_expires_at` is no later than the migration time
- **AND** its facilitator receives no template data from `GET /api/v1/teams/<DEFAULT_TOPICS_TEAM_ID>/trends`, `/action-items`, `/sessions` or `/sessions/:sessionId`, each answering as for a missing team

#### Scenario: The migration is a no-op without template rows
- **GIVEN** no template rows exist in the three tables
- **WHEN** the migration runs
- **THEN** no row in `join_links`, `team_memberships` or `sessions` changes
- **AND** no `team.template_cleanup` audit row is written

### Requirement: The template cleanup is serialised with the constraints and audited

The migration SHALL lock the three tables from before the cleanup until the constraints exist, failing fast on lock contention. For each table in which it changed rows, it SHALL write one `audit_log` row with `operation = 'team.template_cleanup'`, the seeded system user as actor (`actor_global_role = 'system'`), `team_id = DEFAULT_TOPICS_TEAM_ID`, and `metadata` listing each changed row's id and prior values.

#### Scenario: The cleanup is recorded with prior values
- **GIVEN** the template rows of "Open template rows are closed and terminal history is kept"
- **WHEN** the migration runs
- **THEN** one `team.template_cleanup` audit row exists per changed table, whose `metadata` lists the changed row ids with their prior `status`, `revoked_at`, `removed_at` or `facilitator_access_expires_at`

#### Scenario: A concurrent template write cannot slip between cleanup and constraint
- **WHEN** another connection tries to insert a template row while the migration holds its locks
- **THEN** that insert waits and is then refused with SQLSTATE `23514`

### Requirement: Every template refusal on a session, membership or join-link route is audited

Each request refused by the template guard SHALL emit the event `team.template_access_denied` and, subject to "Template denial rows need an actor and are bounded", attempt one `audit_log` row with that operation, the actor's user id, global role and IP, the template `team_id`, and `metadata` with only `endpoint` (method plus route pattern) and `surface` (`session`, `membership` or `join_link`). A failed write SHALL NOT change the response and SHALL be logged with `audit_write_failed: true`.

#### Scenario: A refused draft is audited
- **WHEN** a standing facilitator sends `POST /api/v1/teams/<DEFAULT_TOPICS_TEAM_ID>/sessions/draft`
- **THEN** exactly one `team.template_access_denied` row is written with `metadata` equal to `{ endpoint: "POST /api/v1/teams/:teamId/sessions/draft", surface: "session" }`

#### Scenario: A refused redemption is audited without the token
- **WHEN** an authenticated caller redeems a join link that resolves to the template
- **THEN** exactly one `team.template_access_denied` row is written with `surface: "join_link"`
- **AND** the row's `metadata` does not contain the token

### Requirement: Template denial rows need an actor and are bounded

A refusal with no authenticated user SHALL emit the event only. The actor's global role SHALL be read from `users` when the route has not loaded it, never a placeholder. At most one row SHALL be written per actor and endpoint in any 60-second window, claimed in Redis before the insert; later refusals emit the event with `audit_row_suppressed: true`. A claimed window whose row was not written SHALL be released. The write SHALL be bounded by the audit-write timeout.

#### Scenario: A logged-out refusal emits the event and writes no row
- **WHEN** a caller with no session follows a join link that resolves to the template
- **THEN** the `team.template_access_denied` event is emitted and no `audit_log` row is written

#### Scenario: Repeated refusals by one actor are bounded
- **GIVEN** an authenticated user has been refused by the template guard on one endpoint
- **WHEN** the same user is refused on the same endpoint again within 60 seconds
- **THEN** the response is unchanged, the event is emitted with `audit_row_suppressed: true`, and no further `audit_log` row is written
- **AND** a refusal on a different endpoint, or after the window, writes a row

#### Scenario: The dedupe window is claimed atomically in the dipstick Redis namespace
- **WHEN** an authenticated actor is refused by the template guard
- **THEN** the window is claimed with `SET NX PX 60000` on the key `dipstick:template-denial:<actorUserId>:<endpoint>` before the insert, so concurrent refusals cannot both write
- **AND** if Redis errors, the row is still written

#### Scenario: An actor with no users row writes no row
- **WHEN** the refused actor has no `users` row
- **THEN** no `audit_log` row is written (never a placeholder role) and the failure is logged with `audit_write_failed: true`

#### Scenario: A failed insert does not suppress the next row
- **GIVEN** the `team.template_access_denied` insert for an actor and endpoint fails or times out
- **WHEN** the same actor is refused on the same endpoint again within 60 seconds
- **THEN** that later refusal writes its row, because the claimed slot was released when the insert failed

#### Scenario: The denial row records the actor's real role
- **WHEN** a caller whose `global_role` is `engineer` (the global role of a participant) is refused on a session sub-route for the template
- **THEN** the row's `actor_global_role` is `engineer`

#### Scenario: An audit failure does not change the response
- **GIVEN** the `team.template_access_denied` insert throws
- **WHEN** any guarded request for the template is sent
- **THEN** the response is the same one the endpoint sends for a missing team
- **AND** the failure is logged at error level with `audit_write_failed: true`

#### Scenario: Requests refused before the guard write no template audit row
- **WHEN** a request for the template fails a check that runs before the guard on that route (authentication everywhere; the role or admin checks that precede it on `draft`, TEAM-005, TEAM-006 and the members listing)
- **THEN** that endpoint's `401` or `403` is returned and no `team.template_access_denied` row is written
- **AND** on the session sub-routes and on join-link creation, whose authorization depends on rows the template cannot have, every authenticated caller reaches the guard

### Requirement: The template check recognises every spelling of the template id

The template check SHALL treat a path value as the template whenever Postgres would read it as `DEFAULT_TOPICS_TEAM_ID`, including upper case, no hyphens and braces, so that a route which passes the raw value to SQL cannot be reached with another spelling. It SHALL compare the normalised value, not the string, and SHALL NOT add a non-canonical-id rejection to any route that accepts one today.

#### Scenario: A non-canonical spelling gets the template answer
- **WHEN** an administrator sends `POST /api/v1/teams/{00000000-0000-0000-0000-000000000001}/managers` or `GET /api/v1/teams/00000000000000000000000000000001/members`
- **THEN** the response matches that endpoint's missing-team response, never `200` or `500`
- **AND** one `team.template_access_denied` row is written and no template row is created

#### Scenario: A real team's non-canonical spelling is unchanged
- **WHEN** a caller sends a non-canonical spelling of a real team's id to a guarded route that accepts one today
- **THEN** the response is the same as before this change

### Requirement: The template guard covers every team-addressed session, membership and join-link route

An automated test SHALL enumerate the registered routes from the application instance and select, in any HTTP method, every route whose path matches `/api(/v<N>)?/teams/:<param>/(sessions|members|managers|join-links)` followed by `/` or the end of the path, plus an explicit extra list holding `GET /api/join/:token` and `GET /auth/callback`. There SHALL be no exemption list.

#### Scenario: A new route under the prefix is covered
- **WHEN** a route is registered under `/api/v1/teams/:teamId/sessions/…` in any method
- **THEN** the structural test selects it and fails until that route has a table entry and answers the template with its missing-team response

### Requirement: The structural template test asserts each route's response, audit and row state, and proves it can fail

Each selected route SHALL have an entry in a per-route table that names its actor and request. A selected route without an entry SHALL fail the test. For each route the test SHALL assert that route's template response, the `team.template_access_denied` row when the actor passes authorization, and that no new template row exists in the three tables. A probe self-test SHALL show that an unguarded route under the prefix fails the suite.

#### Scenario: Only a closed set of routes may skip the audit assertion
- **WHEN** a table entry marks a route as refused before the guard
- **THEN** the test fails unless the set of such entries is exactly `GET /api/v1/teams/:teamId/sessions`, `GET /api/v1/teams/:teamId/sessions/:sessionId`, `GET /api/join/:token` and `GET /auth/callback`
- **AND** each such entry still asserts the route's missing-team response and that no new template row exists

#### Scenario: Each audited route is probed with non-canonical spellings
- **WHEN** the structural test exercises a route whose entry expects the audit row
- **THEN** it sends the canonical, the no-hyphen and the braced spelling of the template id
- **AND** each returns the same parity response, never `500`, with the audit row and no new template row
- **AND** on a route that already rejects non-canonical ids at its boundary before authorization (a closed set, today only `POST /api/v1/teams/:teamId/sessions/draft`), the no-hyphen and braced spellings return the same parity response with no audit row and no new template row

#### Scenario: Only draft is exempt from the admin parity assertion
- **WHEN** the structural test runs its `application_admin` pass
- **THEN** every audited route gives the administrator the parity response and one audit row, except the closed set of routes whose authorization refuses an administrator before the guard (today only `POST /api/v1/teams/:teamId/sessions/draft`, which answers its `403` with no row)
- **AND** the test fails unless that set, and the set of boundary-rejecting routes, each equal exactly `["POST /api/v1/teams/:teamId/sessions/draft"]`

#### Scenario: No response leaks the constraint name
- **WHEN** the structural test file finishes
- **THEN** no response body it received contains `_not_template_team`

#### Scenario: A selected route without a table entry fails
- **WHEN** a selected route has no entry in the per-route table
- **THEN** the structural test fails and names the route

#### Scenario: The probe proves the test can fail
- **WHEN** the self-test registers a temporary unguarded `POST /api/v1/teams/:teamId/sessions/__probe` that inserts a session
- **THEN** the structural assertions fail for that route, both when it has no table entry and when it has one (the constraint answers a sanitized `500`, not the expected `404`)

#### Scenario: No template rows remain after the suite
- **WHEN** the structural test file finishes
- **THEN** no template row created during the run exists in `sessions`, `team_memberships` or `join_links`

---

### Requirement: The copy and the restore list share one definition of the canonical default set

The set of topic names copied at team creation and the set of default topic names that TOPIC-002 `defaultTopicsNotActive` reports for a team with no topics SHALL be the same set, defined once by the predicate `team_id = <template> AND is_default = true AND status = 'active'`. For a team that holds some defaults, the list SHALL be the active template defaults the team does not hold as an active linked row, less any suppressed by an active same-name topic (see "defaultTopicsNotActive matches a team's defaults by link, not by name").

#### Scenario: Copied names equal the restore list for an empty team
- **GIVEN** a template state with an archived default (and, separately, a healthy template)
- **WHEN** a team is created and the names it received are compared with the names `defaultTopicsNotActive` reports for a team with no topics
- **THEN** the two sets are equal

#### Scenario: The restore list is the set difference for a team that holds some defaults
- **GIVEN** a team holding some, but not all, of the active template defaults through links
- **WHEN** the team's `defaultTopicsNotActive` is read
- **THEN** it contains exactly the active template defaults the team does not hold as an active linked row, less any suppressed by an active same-name topic

---

### Requirement: A damaged template is signalled to operators and does not fail creation

Team creation SHALL examine every template row, of any status, for three anomalies: `duplicate_active_order` (two or more active default rows share a `display_order`); `non_contiguous_order` (the distinct `display_order` values of the active default rows, sorted, are not exactly 1 to m, where m is the number of distinct values, so a nonzero start (including a start at 0) or any hole counts, and duplicates alone do not; when m = 0, that is, there are no active defaults, the condition holds vacuously and `non_contiguous_order` is NOT raised, because that state is reported by the creation failure below, not by this signal); and `non_default_row` (any row with `is_default = false`, whatever its status). When one or more apply, creation SHALL still succeed and exactly one `warn`-level log entry with message `template_anomaly` SHALL be written per creation request, carrying `templateTeamId`, `anomalies` (every type that applies), `topicIds` and `correlationId` (the request's `request.id`). The entry SHALL contain ids and anomaly codes only, never a topic name, prompt or other row text, and the check SHALL be performed after the creation transaction has committed so that a failure of the check cannot fail or abort creation. `topicIds` SHALL be the de-duplicated union of: all rows sharing a duplicated position, and each non-default row, in canonical order then id, capped at 50; `non_contiguous_order` contributes no ids, so the list MAY be empty. Entries SHALL NOT be de-duplicated across requests: repeated or concurrent creations each write one entry. A healthy template SHALL write no such entry. If the check itself fails, creation SHALL still succeed and a `warn`-level entry with message `template_anomaly_check_failed` SHALL be written, carrying `templateTeamId` and `errCode` (the database error code when the failure is a database error, otherwise absent) and no row text, message or SQL text. No facilitator-visible banner, copy or response field SHALL be added.

#### Scenario: Anomalous template creates the team and logs once
- **GIVEN** a template with an archived non-default row and a position gap
- **WHEN** a new team is created
- **THEN** creation succeeds
- **AND** exactly one `warn` entry `template_anomaly` lists `non_default_row` and `non_contiguous_order`, and `topicIds` holds the non-default row's id

#### Scenario: An archived default is not an anomaly
- **GIVEN** a template whose only irregularity is an archived default (retired through the maintenance endpoints)
- **WHEN** a new team is created
- **THEN** no `template_anomaly` entry is written and the archived default is not copied

#### Scenario: Each anomaly type is detected
- **GIVEN** a template showing, in turn, active defaults starting at position 2, and an archived non-default row
- **WHEN** a new team is created in each state
- **THEN** exactly one entry is written each time, naming `non_contiguous_order` and `non_default_row` respectively, with a closed key set, ids and codes only, and `correlationId` equal to the request id
- **AND** the creation response is unchanged

#### Scenario: Duplicate active position is detected by the pure detector only
- **GIVEN** active template defaults sharing a `display_order`
- **WHEN** `detectTemplateAnomalies` is run over the template facts
- **THEN** it reports `duplicate_active_order`, lists every row at the shared position in `topicIds`, and does not report `non_contiguous_order`
- **AND** there is no route-level `duplicate_active_order` test, because `topics_team_active_order` makes the state unreachable through the route without dropping the index, which the route tests do not do

#### Scenario: No active defaults raises no non-contiguous anomaly
- **GIVEN** no active default rows (m = 0)
- **WHEN** `detectTemplateAnomalies` is run
- **THEN** it reports no anomaly for the active-default set, and creation fails as specified in the requirement "A template with no active defaults fails creation without persisting anything"

#### Scenario: Healthy template is silent
- **GIVEN** the healthy twelve-topic template
- **WHEN** a new team is created
- **THEN** no `template_anomaly` entry is written

#### Scenario: Persistent fault logs on every creation
- **GIVEN** a damaged template left unrepaired
- **WHEN** two teams are created
- **THEN** two `template_anomaly` entries are written, one per request

---

### Requirement: A template with no active defaults fails creation without persisting anything

When the template has no active default rows, `POST /api/v1/teams` SHALL respond HTTP 500 with error code `internal_error` and the message "Team creation is unavailable because the default topic set is not configured. Contact an administrator.", with a `correlationId` in the body and no template id in the body. The transaction SHALL roll back so that no team, membership, topic, session or audit row persists, and an error-level log entry SHALL name the template team id and the correlation id.

#### Scenario: Empty template
- **GIVEN** the template has no active default rows
- **WHEN** a facilitator creates a team
- **THEN** the status is exactly 500, the code is `internal_error`, the message is the one above, the body carries a `correlationId`, and it holds no template id
- **AND** no team, membership, topic, session or audit row from that request exists
- **AND** an error-level entry names the template team id

---

### Requirement: The template's canonical-set invariants are asserted on every merge

An automated integration test SHALL fail, naming the violated invariant, if: the number of active defaults is outside 1 to 15, or two active default names are equal after trim and lowercase; the active default positions are not exactly 1 to N; any default row, active or archived, has an empty (after trim) `name`, `prompt` or `first_session_description`, an invalid `vote_type`, or a value over the maintenance field limits (archived defaults are valid state and are never copied; an archived default alone SHALL NOT fail the suite); any non-default row exists on the template; or any membership or session exists on the template. Separately, while no audited maintenance write exists for the template (no `audit_log` row with the sentinel `team_id` and an `operation` in the explicit five-name list of maintenance operations; `LIKE` is not used), the test SHALL also fail if the active defaults differ from the migration-time baseline list (exactly twelve names, positions, and, for each, `prompt`, `vote_type` and `first_session_description`); once such a row exists the baseline-content check SHALL be reported as skipped with its reason, never as passed. The checks are a pure function over fetched rows, so the failure messages are themselves tested. The baseline list lives in the invariants test file, is the factory seed, and SHALL be updated only by a migration that edits the seed; an administrator edit made through the maintenance endpoints never updates it. Because Vitest runs files in parallel and several files swap or archive template rows, the invariants test and every test that mutates the template (including every maintenance test) SHALL run under a cross-process Postgres advisory lock on a fixed key (`acquireTemplateLock` / `withTemplateLock`), SHALL restore the template through the shared snapshot helper, and SHALL delete the maintenance audit rows it created (selected by the explicit five-name list); tests that only create teams take no lock and derive expectations from an in-test snapshot, never from the baseline list.

#### Scenario: An archived default is valid
- **WHEN** a default is archived through the maintenance endpoints
- **THEN** the invariants test does not fail and the archived default is not copied to new teams

#### Scenario: A zero-active template fails
- **WHEN** a migration or fault leaves no active default
- **THEN** the invariants test fails and names the active-count invariant

#### Scenario: A seed edit that changes a default's prompt fails CI
- **GIVEN** no maintenance audit row exists
- **WHEN** a migration changes the `prompt` of a baseline default on the template
- **THEN** the invariants test fails and names the "baseline content" invariant

#### Scenario: Baseline content is skipped, not passed, after an audited edit
- **GIVEN** an audited maintenance row exists
- **WHEN** the invariants test runs
- **THEN** the baseline-content check is reported as skipped with its reason, and the structural invariants still run

#### Scenario: A maintenance test cleans up
- **WHEN** a maintenance test finishes
- **THEN** the template equals its pre-test snapshot and no `topic.default_*` audit row from the test remains

### Requirement: The assign-defaults endpoint is covered by the template guard and shares the canonical copy

`POST /api/v1/teams/:teamId/topics/assign-defaults` writes `topics` for a `:teamId` and therefore falls under "The template team is never written through a team-scoped topic-write endpoint": its template check runs after the non-canonical id rejection, after authorization and after team existence, answers with the same `404 TEAM_NOT_FOUND` response the endpoint gives a missing team, and writes the `topic.write_denied_template` audit row with `metadata.attempted_operation = 'topic.defaults_assigned'`. The structural template test (`teams/__tests__/template-team-guard-source.test.ts`) SHALL cover this route. The endpoint SHALL copy the canonical set with the same routine that team creation uses, so there is one definition of the canonical default set for creation, restore and recovery.

#### Scenario: The structural template test covers the new route
- **WHEN** the structural template test runs
- **THEN** it exercises `assign-defaults` against the template team and asserts the `404` response, the `topic.write_denied_template` row with `attempted_operation = 'topic.defaults_assigned'`, and that the template's rows are unchanged

#### Scenario: The recovered team matches a freshly created team
- **WHEN** the defaults are assigned to a team with zero active topics
- **THEN** the team's active topics equal, in text, vote type, description, default flag and order, those a freshly created team receives, and carry no annotation fields

### Requirement: An empty template is a refusal for assign-defaults, never a partial or empty success

When the template has no active default rows, `assign-defaults` SHALL respond `500` with `error.code` `DEFAULT_TOPICS_UNAVAILABLE`, roll back, and persist nothing. The body SHALL carry a fixed message, a `correlationId`, and no template id. The message SHALL be: "The default topic template is empty or unavailable, so nothing was assigned. An operator needs to fix the default topic template (see "Zero-topic teams" in the deployment runbook, docs/deployment.md), then try again." This is distinct from team creation's generic message because the caller here is an authenticated application administrator who can act on it.

#### Scenario: Empty template gives the admin-facing message
- **GIVEN** the template has no active default rows
- **WHEN** an `application_admin` posts to `assign-defaults` for a team with zero active topics
- **THEN** the status is `500`, the code is `DEFAULT_TOPICS_UNAVAILABLE`, the message is the one above, the body carries a `correlationId`, and it holds no template id
- **AND** the team still has zero active topics

### Requirement: A team default records which template default it was copied from

`topics` SHALL have a nullable column `template_topic_id`, a foreign key to `topics(id)` with `ON DELETE RESTRICT`. A team topic is **linked** when `template_topic_id` equals the id of a template default row. The link means identity ("this row was copied from that template default"); it MAY be read to resolve the wording a restore applies (see `restore-at-current-default-wording`) and SHALL NOT be used to propagate template edits to active team rows, sessions or snapshots (BRD 6.4). The copy performed at team creation and by zero-topic `assign-defaults` SHALL set `template_topic_id` to the source template row's id in the same single `INSERT ... SELECT` statement as the rest of the row; no second statement or UPDATE pass SHALL set it. A custom topic (`is_default = false`) SHALL never have a link. A template-team row SHALL never have a link. The link carries no uniqueness guarantee: a team MAY hold more than one row linked to one template default (for example an archived row and a fresh row inserted by a later zero-topic assign-defaults); there is no database uniqueness guarantee, and restore resolves such duplicates by restore order (see `restore-at-current-default-wording`). Template defaults are archived, never deleted; a delete of a referenced template row SHALL be refused by the database (SQLSTATE 23503; the admin API archives and cannot reach this). `template_topic_id` SHALL NOT appear in any API response.

#### Scenario: Team creation links every copied default
- **WHEN** a new team is created
- **THEN** each copied row's `template_topic_id` equals the id of the template row it was copied from, and no other topic of the team has a link

#### Scenario: Zero-topic assign-defaults links every copied default
- **GIVEN** a zero-topic team
- **WHEN** an administrator assigns the default topics
- **THEN** each inserted row's `template_topic_id` equals its source template row id

#### Scenario: assign-defaults on a team whose topics are all archived
- **GIVEN** a team whose topics are all archived and which holds linked rows for some template defaults
- **WHEN** an administrator assigns the default topics
- **THEN** the response is 200, fresh linked active rows are inserted for every active template default, the archived rows stay archived with their own text, and `topicCount` and the audit `topic_count` equal the number of rows inserted
- **AND** only canonical template text enters the team (no archived team-authored text is revived)
- **AND** the team's `defaultTopicsNotActive` afterwards omits those defaults

#### Scenario: The copy remains one statement
- **WHEN** the copy function's SQL is inspected by the existing E8 structural test
- **THEN** it is exactly one `INSERT INTO topics ... SELECT` whose column list includes `template_topic_id`, with no following UPDATE and no `ON CONFLICT` clause (matched by regex on the SQL text)

#### Scenario: Only the copy writes the link
- **WHEN** the structural test scans the SQL in `packages/backend/src`
- **THEN** the only statement writing `template_topic_id` is the one in `copyCanonicalDefaults`; any other writer fails the test

#### Scenario: Custom topics are never linked
- **WHEN** a facilitator adds a custom topic whose name equals a template default's name
- **THEN** its `template_topic_id` is NULL
- **AND** an attempt to give a custom row or a template-team row a link is refused by the database

#### Scenario: A referenced template row cannot be deleted
- **GIVEN** a team row linked to template default D
- **WHEN** a delete of D is attempted
- **THEN** it is refused and the link and the team row are unchanged

#### Scenario: Rename and archive keep the link
- **GIVEN** team T holds a linked "Pulse"
- **WHEN** the team renames its copy, the team archives and restores it, or an administrator renames the template default
- **THEN** the link is unchanged and restore reactivates the same row

#### Scenario: Archived and active rows for one default are read as held
- **GIVEN** a team holding an archived linked row and an active linked row for one template default
- **THEN** `defaultTopicsNotActive` does not list that default (the active linked row wins)

#### Scenario: Two teams link independently
- **GIVEN** two teams created from the same template
- **THEN** each holds its own row linked to the same template default id, and neither affects the other

### Requirement: defaultTopicsNotActive matches a team's defaults by link, not by name

TOPIC-002 `defaultTopicsNotActive` SHALL list, for each ACTIVE template default, at most one entry. A template default is matched to the team's row through `template_topic_id`; a custom topic SHALL never match. A default whose linked row is active is not listed. When a team holds several linked rows for one template default, an active one is preferred, then the lowest id. For a linked, non-active best row the entry SHALL carry the team row's `id` as `topicId`, the TEMPLATE default's current `name` (the name the topic will come back under on restore), and `isArchived` true. No new field is added to the entry. For a default with no linked row the entry SHALL carry the template default's id and name and `isArchived` false, as before. An entry SHALL NOT be listed when an active team row other than the entry's own linked row (custom, or a default linked to a different template default) has a name that, under `normalizeTopicNameForMatch`, equals the entry's name (the template name for both linked and unlinked entries), because restoring it would be rejected by the active-name rule. The response shape is otherwise unchanged. Archived template defaults are not listed.

#### Scenario: An archived linked default is offered under the template name
- **GIVEN** T archived its linked "Pulse" and the template default has since been renamed "Heartbeat"
- **THEN** the entry has T's row id, name "Heartbeat" and `isArchived` true, and T's active topics keep their names

#### Scenario: A custom topic no longer hides a default
- **GIVEN** T has an archived custom topic named like a template default, or an active custom topic with a different name
- **THEN** the default is still listed if T does not hold its linked row actively

#### Scenario: An active same-name topic suppresses the offer
- **GIVEN** T lacks a default's linked row and holds an ACTIVE custom topic with the default's name (differing only in case or surrounding spaces)
- **THEN** that default is not listed
- **AND** the same holds when the active same-name row is a default linked to a different template default
- **AND** if restore is attempted anyway it answers `409 TOPIC_NAME_ACTIVE` and changes nothing (never a 500)

#### Scenario: An archived template default is not listed
- **GIVEN** the template archived a default D that T holds neither actively nor archived
- **THEN** D is not listed

#### Scenario: Another team's linked rows do not affect the read
- **GIVEN** team B holds a differently named linked row for the same template default as team A
- **THEN** team A's `defaultTopicsNotActive` is identical with and without team B's row

#### Scenario: Unlinked legacy default
- **GIVEN** T holds an unlinked `is_default` row (NULL link) whose name differs from every template default
- **THEN** every active template default for which T has no linked row is listed with the template id and name, and the response shape is unchanged
- **AND** TOPIC-005 called with that template id answers the existing team-scoped 404 and creates no row

### Requirement: Copying the default set accepts any legal template text

The routine shared by `POST /api/v1/teams` (copy-on-create) and `assign-defaults` SHALL copy a template topic's name, prompt and first-session description without length failure for any text the template can legally hold, including a first-session description of 800 code points and a prompt of 400 emoji. The copy SHALL NOT truncate or alter the text.

#### Scenario: Team creation copies an 800-code-point description
- **GIVEN** an active template default whose description is 800 code points and whose prompt is 400 emoji
- **WHEN** a team is created
- **THEN** the team topic's description and prompt equal the template's and the request succeeds

#### Scenario: Assign-defaults copies an 800-code-point description
- **GIVEN** the same template default and a team with zero active topics
- **WHEN** an administrator assigns defaults to that team
- **THEN** the team topic's description and prompt equal the template's and the request succeeds
