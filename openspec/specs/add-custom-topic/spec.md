# add-custom-topic

## Purpose

Defines `POST /api/v1/teams/:teamId/topics`, which lets a standing, org-wide facilitator (one not an active member of the target team), or an application administrator (on any team, whether or not a member, per BRD FR-8.2), add a custom topic to a team once that team's topic customization lock (see the `topic-customization-lock` capability) is no longer active. This spec covers: the request/response contract; field validation and its 422 error shape; the fixed check-ordering cascade (identity/role, team existence, lock, then body validation) and its anti-enumeration timing-floor guarantee; concurrency-safe `displayOrder` assignment; and audit logging of successful creations.

This spec does NOT cover: the lock-check function itself, the `isCustomizationLocked` read-side flag, or the general 403/409 rejection contract shared across topic-write endpoints (see `topic-customization-lock`) — this spec states this endpoint's own use of that shared contract and adds only what is specific to it (body validation, `displayOrder` assignment, the success audit event).

**Implementation note — files:** The endpoint is implemented in `packages/backend/src/routes/topics.ts`, registered in `packages/backend/src/app.ts`. Its identity/role check is `checkAddCustomTopicAuthorization` (in `topics.ts`, beside the archive/restore/reorder wrappers), which delegates to `checkStandingFacilitatorOrAdminAuthorization` (`packages/backend/src/auth/standing-facilitator-access-helper.ts`) — the same administrator-admitting decision TOPIC-002/004/005/006 use, built on the standing-facilitator query `POST /api/v1/teams/:teamId/sessions/draft` (`facilitator-sessions.ts`) also uses — and applies the timing floor before either `403`. It uses `hasCompletedFirstSession` (`packages/backend/src/auth/topic-lock-helper.ts`) for the lock gate.

**Implementation note — error envelope `field` property:** Every rejection on this endpoint, including `422`, uses this codebase's standard error envelope (`{ error: { category, code, message, correlationId } }`). For `422` specifically, the envelope also carries `error.field`, naming the single failing field (e.g. `"name"`, `"prompt"`, `"voteType"`, `"firstSessionDescription"`). No prior endpoint in this codebase needed a field-identifying property on its error envelope, so `error.field` is introduced by this endpoint as an extension of the standard shape, not a deviation from it; other error categories on this endpoint (`403`, `404`, `409`) do not set it.

---

## Requirements

### Requirement: A standing facilitator or application administrator can add a custom topic to an unlocked team
`POST /api/v1/teams/:teamId/topics` SHALL allow an authenticated user to create a new custom topic for the target team when the user either has `global_role = 'facilitator'` and is not an active member of that team, or has `global_role = 'application_admin'` (on any team, whether or not they are a member of it, per BRD FR-8.2), provided the team's customization lock (per the `topic-customization-lock` capability) is not active. The request body SHALL require `name` (non-empty after trim, ≤100 Unicode code points after trim), `prompt` (non-empty after trim, ≤500 code points after trim), and `voteType` (one of `finger`, `roman`, `modified_roman`), and MAY include `firstSessionDescription` (≤800 Unicode code points after trim; see the 422 validation requirement for units, trimming and the exact limits). The created topic SHALL be marked `isDefault: false` and SHALL be assigned `displayOrder` equal to one greater than the current maximum `displayOrder` among the team's active topics. An administrator's request SHALL be subject to the same body rules, lock, and check order as a facilitator's; the role grants no exemption from either. **Administrators and team membership (#208).** An `application_admin` SHALL be admitted whatever their membership on the target team: none, or any value of `team_memberships.role` (today `participant` or `engineering_manager`). This is a decided rule (BRD FR-8.2; decision record `08b - Member Admin Topic Writes - Decision`). The product owner decided (#208) that administrators are a trusted role and are not barred from topic configuration by team membership. This decision covers TOPIC-002..006 only; it does not change any other administrator restriction. The non-member condition applies to facilitators only. The in-transaction `topic.*` audit row with `actor_global_role = 'application_admin'` and `team_id` is the permanent record of every administrator topic addition; it is not an interim control.

#### Scenario: A valid request creates a custom topic
- **WHEN** a standing facilitator who is not a member of the team submits a request with a valid `name`, `prompt`, and `voteType` against an unlocked team
- **THEN** the response is `201 Created`
- **AND** the response body includes the new topic's `topicId`, `name`, `prompt`, `voteType`, `displayOrder`, `isDefault: false`, and `createdAt`

#### Scenario: An application administrator who is not a team member creates a custom topic
- **WHEN** a user with `global_role = 'application_admin'` who has no active membership on the team submits a request with a valid `name`, `prompt`, and `voteType` against an unlocked team whose active topics have display orders `0` through `n`
- **THEN** the response is `201 Created` with `isDefault: false`
- **AND** the new topic is assigned `displayOrder = n + 1`

#### Scenario: An application administrator who is a team member creates a custom topic
- **WHEN** a user with `global_role = 'application_admin'` who has an active (`removed_at IS NULL`) membership on the team submits a valid request against that unlocked team
- **THEN** the response is `201 Created`
- **AND** the new topic is appended at the end of the team's display order
- **AND** exactly one `audit_log` row with `operation = 'topic.custom_added'` and `actor_global_role = 'application_admin'` is written in the same transaction as the topic `INSERT`

#### Scenario: A new topic is appended to the end of the display order
- **WHEN** a custom topic is successfully created for a team whose active topics currently have display orders `0` through `n`
- **THEN** the new topic is assigned `displayOrder = n + 1`

#### Scenario: An optional firstSessionDescription is stored when provided
- **WHEN** a valid request includes a `firstSessionDescription`
- **THEN** the created topic's `firstSessionDescription` is persisted with the submitted value

#### Scenario: A valid request omitting firstSessionDescription succeeds
- **WHEN** a valid request omits `firstSessionDescription`
- **THEN** the topic is created successfully with `firstSessionDescription` set to null

#### Scenario: An administrator's add does not change a session whose room is already open
- **WHEN** a team has a session whose room is open (its `session_topics` snapshot already taken), and an `application_admin` successfully adds a custom topic to that team
- **THEN** the open session's `session_topics` rows, their topics, and their order are unchanged
- **AND** the new topic is part of the team's active topic configuration for the next room opened

#### Scenario: An application administrator who is the team's engineering manager can add a custom topic to that team
- **WHEN** a user with `global_role = 'application_admin'` who holds an active `engineering_manager` membership on the target team submits a valid add request against that unlocked team
- **THEN** the response is `201 Created` and the new topic is appended at the end of the team's display order
- **AND** exactly one `audit_log` row with `operation = 'topic.custom_added'` is written in the same transaction, with `actor_global_role = 'application_admin'`, `actor_user_id` set to the administrator, and `team_id` set to the team

### Requirement: Add Custom Topic validates required fields and rejects invalid submissions with 422
`POST /api/v1/teams/:teamId/topics` SHALL reject a request with `422 Unprocessable Entity` if `name` is missing, empty after trim, or longer than 100 Unicode code points after trim; if `prompt` is missing, empty after trim, or longer than 500 code points after trim; if `voteType` is missing or not one of `finger`, `roman`, `modified_roman`; or if a provided `firstSessionDescription` is longer than 800 code points after trim. Length is evaluated on the trimmed value, and the stored `name`, `prompt` and `firstSessionDescription` are the TRIMMED values (a description that is empty after trim is stored as `null`), so a description of 800 code points followed by trailing spaces is accepted and stored without the spaces. Rows stored before this change are not rewritten. A trimmed value whose UTF-16 length exceeds twice its limit is rejected before code points are counted. Each code point counts once: a single-code-point emoji counts as 1, while a combined emoji sequence (a ZWJ family, a flag, a skin-tone modifier) or a decomposed accent counts as several. The field is not otherwise sanitised, so an unpaired surrogate counts as 1. The limits SHALL be the team limits from the shared constants (`TEAM_TOPIC_LIMITS` in `packages/shared`), with no literal limit number in the validator. Each 422 `error.message` SHALL contain the decimal current limit of the failing field, taken from that constant (exact wording is free). For every field, the maximum accepted for a template topic SHALL be less than or equal to the maximum accepted here, in the same unit, so that any text a template topic can legally hold is accepted by this endpoint. The validation error response SHALL identify the failing field via `error.field` in the standard error envelope (see this spec's Purpose note on `error.field`). No topic SHALL be created when validation fails. This check is evaluated last, after team existence, identity/role authorization, and the customization lock all pass (see "Add Custom Topic evaluates checks in a fixed order" below) — a request that fails an earlier check receives that check's rejection, never `422`, regardless of whether its body would also have failed validation (for example, a non-facilitator sending an 801-code-point description still receives `403`). The route SHALL set a request `bodyLimit` of 32 KiB, so a larger body is rejected with `413` before any handler check and stored text cannot be unbounded by padding. The `413` is Fastify's default error response; the Add route does not map it to the admin routes' `BODY_TOO_LARGE` envelope, and clients SHALL NOT depend on a particular body for it. The topic annotation limit (500, UTF-16) is a separate rule and is unchanged. The 422 `error.message` SHALL NOT echo the submitted value, and the failing value SHALL NOT be logged.

#### Scenario: Missing name is rejected
- **WHEN** a request omits `name`
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "name"`
- **AND** no topic is created

#### Scenario: Missing prompt is rejected
- **WHEN** a request omits `prompt`
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "prompt"`
- **AND** no topic is created

#### Scenario: Missing or invalid voteType is rejected
- **WHEN** a request omits `voteType` or supplies a value other than `finger`, `roman`, or `modified_roman`
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "voteType"`
- **AND** no topic is created

#### Scenario: Duplicate prompts are not rejected
- **WHEN** a request submits a `prompt` identical to an existing topic's prompt for the same team
- **THEN** the topic is created successfully as a distinct record; prompt uniqueness is not enforced

#### Scenario: Name limit boundary
- **WHEN** a request supplies a `name` of exactly 100 code points
- **THEN** the topic is created
- **WHEN** a request supplies a `name` of 101 code points
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "name"`

#### Scenario: Prompt limit boundary
- **WHEN** a request supplies a `prompt` of exactly 500 code points
- **THEN** the topic is created
- **WHEN** a request supplies a `prompt` of 501 code points
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "prompt"`

#### Scenario: Description limit boundary is 800
- **WHEN** a request supplies a `firstSessionDescription` of exactly 800 code points
- **THEN** the response is `201` and the stored description equals the submitted text
- **WHEN** a request supplies a `firstSessionDescription` of 800 code points followed by 5 trailing spaces
- **THEN** the response is `201` and the stored description is the 800 code points without the spaces
- **WHEN** a request supplies a `firstSessionDescription` of 801 code points
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "firstSessionDescription"`
- **AND** the message contains "800"

#### Scenario: Add stores trimmed text
- **WHEN** a request supplies a name, prompt and description each padded with leading and trailing spaces
- **THEN** the stored name, prompt and description are the trimmed values
- **WHEN** a request supplies a `firstSessionDescription` of only spaces
- **THEN** the response is `201` and the stored description is `null`

#### Scenario: Padding cannot grow stored size
- **WHEN** a request body larger than 32 KiB (for example a description of 800 code points followed by 100000 spaces) is sent
- **THEN** the response is `413` and no topic is created

#### Scenario: Oversize values are rejected before counting
- **WHEN** a request supplies a `firstSessionDescription` whose trimmed UTF-16 length exceeds 1600
- **THEN** the response is `422` with `error.field: "firstSessionDescription"`

#### Scenario: A maximal escaped body is accepted
- **WHEN** a request sends a name, prompt and description of 100, 500 and 800 astral code points as JSON `\u` escapes
- **THEN** the response is `201`

#### Scenario: Validation order is unchanged for non-members
- **WHEN** a non-member sends an 801-code-point description
- **THEN** the response is `403`, no rate-limit budget is consumed, and the validator is not reached

#### Scenario: Limits are counted in code points
- **WHEN** a request supplies a `prompt` of 500 single-code-point emoji (1000 UTF-16 units) and a `firstSessionDescription` of 800 such emoji
- **THEN** the topic is created

#### Scenario: Every 422 message contains its limit
- **WHEN** a request is rejected for an over-limit `name`, `prompt` or `firstSessionDescription`
- **THEN** `error.message` contains "100", "500" or "800" respectively

#### Scenario: Every legal template text is accepted
- **GIVEN** texts at the template maximum: a name of 60 emoji, a prompt of 400 emoji and a description of 800 emoji
- **WHEN** they are submitted to this endpoint
- **THEN** the response is `201`

### Requirement: Add Custom Topic enforces the customization lock and standing-facilitator-or-administrator authorization
`POST /api/v1/teams/:teamId/topics` SHALL reject a request with `403 Forbidden` and reason code `NOT_A_FACILITATOR` if the caller's `global_role` is neither `facilitator` nor `application_admin` (including a caller whose session's user has no `users` row), with the message "Only a facilitator or an application admin can add a custom topic."; SHALL reject a request with `403 Forbidden` and reason code `FACILITATOR_IS_TEAM_MEMBER` if the caller is a facilitator but is an active member of the target team, with the unchanged message "A facilitator cannot add a custom topic to a team they are a member of."; SHALL NOT reject an `application_admin` on either `403` ground, whatever their membership of the target team; SHALL reject a request with `404 Not Found` if the `teamId` path parameter does not reference an existing team, evaluated only after the identity/role check passes; and SHALL reject a request with `409 Conflict` and reason code `TOPIC_CUSTOMIZATION_LOCKED` if the target team's customization lock is active, evaluated only after the team is confirmed to exist. The lock SHALL apply identically to administrators and facilitators. No topic SHALL be created when any of these rejections occurs. Every rejection's reason code and message are carried in this codebase's standard error envelope (`{ error: { category, code, message, correlationId } }`), not a bare top-level `{ code, message }` body.

The team-existence check treats a deactivated team (`teams.deactivated_at IS NOT NULL`) as existing — it is not equivalent to a nonexistent team for this endpoint's `404` — matching every other write-adjacent existence check in this codebase except `GET /api/v1/teams/facilitatable`'s listing-scoped filter, which does not apply here.

This endpoint's administrator arm SHALL NOT be shared with `PUT /api/v1/teams/:teamId/topics/:topicId/annotation` (TOPIC-007), which remains facilitator-only under BRD FR-8.7.

#### Scenario: A deactivated team is not treated as nonexistent
- **WHEN** a standing facilitator who is not a member of the target team submits an otherwise-valid request against a team whose `deactivated_at` is set, and the team is unlocked
- **THEN** the topic is created successfully; deactivation alone does not produce a `404`

#### Scenario: A caller who is neither facilitator nor administrator is rejected before the lock is evaluated
- **WHEN** a caller whose `global_role` is neither `facilitator` nor `application_admin` (an engineer, an engineering manager, or a caller with no `users` row) submits an otherwise-valid request against a locked team
- **THEN** the response is `403 Forbidden` with reason code `NOT_A_FACILITATOR` and message "Only a facilitator or an application admin can add a custom topic."
- **AND** the response does not reveal the team's lock state

#### Scenario: A facilitator who is a team member is rejected before the lock is evaluated
- **WHEN** a facilitator who is an active member of the target team submits an otherwise-valid request against that team
- **THEN** the response is `403 Forbidden` with reason code `FACILITATOR_IS_TEAM_MEMBER` and message "A facilitator cannot add a custom topic to a team they are a member of."

#### Scenario: An otherwise-authorized facilitator is rejected when the team is locked
- **WHEN** a standing facilitator who is not a member of the target team submits an otherwise-valid request against a team with zero completed sessions
- **THEN** the response is `409 Conflict` with reason code `TOPIC_CUSTOMIZATION_LOCKED`
- **AND** no topic is created

#### Scenario: An application administrator is rejected when the team is locked
- **WHEN** an `application_admin` submits an otherwise-valid request against a team with zero completed sessions
- **THEN** the response is `409 Conflict` with reason code `TOPIC_CUSTOMIZATION_LOCKED`
- **AND** one `audit_log` row with `operation = 'topic.write_denied_locked'`, `actor_global_role = 'application_admin'`, and `metadata.attempted_operation = 'topic.custom_added'` is written before the `409` is returned
- **AND** no topic is created and no `topic.custom_added` audit row is written

#### Scenario: Add Custom Topic is available regardless of which facilitator has run sessions for the team
- **WHEN** a standing facilitator who has never run any session for the target team submits a valid request against that team, and the team is unlocked
- **THEN** the topic is created successfully; prior session history with this specific facilitator is not required

### Requirement: Add Custom Topic evaluates checks in a fixed order — identity/role, team existence, lock, then body validation, then active-name rule
`POST /api/v1/teams/:teamId/topics` SHALL evaluate the following checks in this order, rejecting on the first one that fails and evaluating no later check — nor reporting its outcome — once an earlier one has already failed: (1) identity/role authorization (`403 Forbidden`, `NOT_A_FACILITATOR` or `FACILITATOR_IS_TEAM_MEMBER`; an `application_admin` always passes this check); (1b) the topic-write rate limit (`503 Service Unavailable`, `TOPIC_WRITE_RATE_LIMIT_UNAVAILABLE`, or `429 Too Many Requests`, `TOPIC_WRITE_BURST_LIMIT_EXCEEDED` or `TOPIC_WRITE_DAILY_LIMIT_EXCEEDED`; see `topic-write-rate-limiting`); (2) team existence (`404 Not Found`, `TEAM_NOT_FOUND`); (2a) the template team — a `teamId` equal to `DEFAULT_TOPICS_TEAM_ID` is answered exactly as a nonexistent team (`404 Not Found`, `TEAM_NOT_FOUND`) (see `default-topic-provisioning`, Requirement: The template team is never written through a team-scoped topic-write endpoint); (3) the customization lock (`409 Conflict`, `TOPIC_CUSTOMIZATION_LOCKED`); (4) request body validation (`422 Unprocessable Entity`); (5) the active-name rule — the submitted name, after `trim()` and `toLowerCase()`, duplicates the name of an active topic of the same team (`409 Conflict`, `TOPIC_NAME_ACTIVE`), evaluated inside the per-team transaction lock after validation passes. This ordering is stated once, here, as the canonical sequence; the individual requirements above and below describe each check's own condition and reason code but defer to this requirement for their relative order. The order SHALL be the same for administrators and facilitators.

The shipped handler SHALL also apply a constant minimum response-time floor (`applyTimingFloor`) at every one of these early-return points, plus the `201` success path, the `TOPIC_NAME_ACTIVE` rejection and the rate-limit `429` and `503` returns, so that this ordering's status-code-level anti-enumeration guarantee is not reopened through response-latency differences. The assertion is that `applyTimingFloor` is invoked on those paths, not a measured latency (measurement is #305). This includes the template-team `404`, both `403` branches emitted by the administrator-aware authorization check and the `404` and `409` returns reached by an administrator. A status-code ordering alone is not sufficient for this requirement to be considered met.

#### Scenario: A request against a nonexistent team is rejected with 404
- **WHEN** a standing facilitator who is not an active member of any team submits a request against a `teamId` that does not correspond to any existing team
- **THEN** the response is `404 Not Found` with reason code `TEAM_NOT_FOUND`
- **AND** no topic is created

#### Scenario: A caller who is neither facilitator nor administrator receives 403 rather than 404 against a nonexistent team
- **WHEN** a caller whose `global_role` is neither `facilitator` nor `application_admin` submits a request against a `teamId` that does not correspond to any existing team
- **THEN** the response is `403 Forbidden` with reason code `NOT_A_FACILITATOR`
- **AND** the response does not reveal whether the team exists

#### Scenario: A caller who is neither facilitator nor administrator submitting an invalid body still receives 403, not 422
- **WHEN** a caller whose `global_role` is neither `facilitator` nor `application_admin` submits a request with a missing `name` and an invalid `voteType` against any team
- **THEN** the response is `403 Forbidden` with reason code `NOT_A_FACILITATOR`
- **AND** the response does not include `error.field`

#### Scenario: A locked team's rejection takes priority over an invalid body
- **WHEN** a standing facilitator who is not a member of the target team submits a request with an invalid `name` against a team with zero completed sessions
- **THEN** the response is `409 Conflict` with reason code `TOPIC_CUSTOMIZATION_LOCKED`
- **AND** the response does not include `error.field`

#### Scenario: A request against a nonexistent team with an invalid body still receives 404, not 422
- **WHEN** a standing facilitator who is not an active member of any team submits a request with a missing `prompt` against a `teamId` that does not correspond to any existing team
- **THEN** the response is `404 Not Found` with reason code `TEAM_NOT_FOUND`
- **AND** the response does not include `error.field`

#### Scenario: An administrator against a nonexistent team with an invalid body receives 404, not 422
- **WHEN** an `application_admin` submits a request with a missing `prompt` against a canonical-format `teamId` that does not correspond to any existing team
- **THEN** the response is `404 Not Found` with reason code `TEAM_NOT_FOUND`
- **AND** the response does not include `error.field`

#### Scenario: An administrator against a locked team with an invalid body receives 409, not 422
- **WHEN** an `application_admin` submits a request with an invalid `name` against a team with zero completed sessions
- **THEN** the response is `409 Conflict` with reason code `TOPIC_CUSTOMIZATION_LOCKED`
- **AND** the response does not include `error.field`

#### Scenario: An administrator against an unlocked team with an invalid body receives 422
- **WHEN** an `application_admin` submits a request omitting `voteType` against an unlocked, existing team
- **THEN** the response is `422 Unprocessable Entity` with `error.field: "voteType"`
- **AND** no topic is created

#### Scenario: Every early return reachable through the administrator-aware check applies the timing floor
- **WHEN** an `application_admin` request ends in `404` (nonexistent team) or `409` (locked team), or a request ends in `403 NOT_A_FACILITATOR` (engineer or engineering manager) or `403 FACILITATOR_IS_TEAM_MEMBER` (member-facilitator)
- **THEN** `applyTimingFloor` has been applied before the response is sent

#### Scenario: The template team is rejected with 404 before the customization lock (tested in both lock states)
- **WHEN** a standing facilitator or an `application_admin` with an invalid body submits a request against `teamId = DEFAULT_TOPICS_TEAM_ID`, in either lock state
- **THEN** the response is `404 Not Found` with reason code `TEAM_NOT_FOUND`
- **AND** the customization lock is not evaluated and no `topic.write_denied_locked` row is written
- **AND** exactly one `topic.write_denied_template` row is written, with `metadata.attempted_operation = "topic.custom_added"`
- **AND** the response matches this endpoint's own nonexistent-team `404` (see `default-topic-provisioning`)
- **AND** the response does not include `error.field`
- **AND** no topic is created

#### Scenario: An over-budget actor receives 429 before team existence, template, lock or body checks
- **WHEN** an authorized actor who is over the topic-write budget submits an add-custom-topic request against a nonexistent team, the template team, a locked team, or with an invalid body
- **THEN** the response is `429 Too Many Requests` with the same body in every case
- **AND** no `topic.write_denied_template` or `topic.write_denied_locked` row is written

#### Scenario: A caller who fails authorization receives 403, never 429
- **WHEN** a caller who fails identity/role authorization submits an add-custom-topic request, however many requests that caller has made
- **THEN** the response is `403 Forbidden`

#### Scenario: A locked team never receives the name-conflict rejection
- **WHEN** a standing facilitator or an `application_admin` submits a request whose name duplicates an active topic against a team with zero completed sessions
- **THEN** the response is `409 Conflict` with reason code `TOPIC_CUSTOMIZATION_LOCKED`
- **AND** the body contains no `conflictingTopicId` or `conflictingName`

#### Scenario: An invalid body is rejected with 422 before the name rule is evaluated
- **WHEN** a request whose `name` is empty or whitespace-only (or whose `voteType` is invalid) is submitted against an unlocked team
- **THEN** the response is `422 Unprocessable Entity`, never `TOPIC_NAME_ACTIVE`

### Requirement: Add Custom Topic rejects a name that duplicates an active topic of the same team
`POST /api/v1/teams/:teamId/topics` SHALL reject a request whose `name`, after `trim()` and `toLowerCase()` (no locale argument; `normalizeTopicNameForMatch`), equals the name of any ACTIVE topic of the same team, with `409 Conflict`, reason code `TOPIC_NAME_ACTIVE`, in the house error envelope (`buildErrorEnvelope`, category `precondition_failed`, with `correlationId`) with `conflictingTopicId` and `conflictingName` (the conflicting topic's stored name; a string, possibly empty, never null) as additional keys inside `error`. The response SHALL carry `Cache-Control: no-store` and SHALL be identical in shape for every role. No other normalisation applies: letters with and without diacritics, NFC and NFD forms, and differing internal whitespace are different names. Archived topics and prompt text SHALL NOT be considered; a duplicate prompt remains allowed. When several active topics match, the one with the lowest `display_order`, then lowest `id`, is named. The check SHALL run inside the per-team advisory transaction lock, before the `display_order` read and the insert, so that concurrent requests whose names match after normalisation yield exactly one success and the rest `TOPIC_NAME_ACTIVE`. A rejected request SHALL insert no row, leave no gap in `display_order`, and write no `audit_log` row (a name conflict is a validation outcome, not an access-control event; contrast `topic.write_denied_locked`). No log line is required or asserted; any log emitted SHALL NOT contain the submitted name or the conflicting name. When the topic-write rate limiter is unavailable the existing fail-closed `503` applies and `TOPIC_NAME_ACTIVE` is never returned. The response SHALL NOT echo the submitted name. No request parameter, header, body field, role (including `application_admin`) or setting SHALL change this outcome. This is a duplicate-prevention rule, not a uniqueness guarantee; existing duplicates are not affected.

#### Scenario: A name matching an active topic is rejected
- **WHEN** a facilitator adds a topic named " safety " to a team whose active topic is named "Safety"
- **THEN** the response is `409 Conflict` with `TOPIC_NAME_ACTIVE`, `conflictingName: "Safety"` and the active topic's id as `conflictingTopicId`
- **AND** no topic is created, no `topic.custom_added` row is written, and the next successful add receives the next unused `display_order`

#### Scenario: Limiter unavailable never yields a name answer
- **WHEN** the topic-write rate limiter is unavailable and an Add with a conflicting name is submitted
- **THEN** the response is the existing `503` (`TOPIC_WRITE_RATE_LIMIT_UNAVAILABLE`), not `409`

#### Scenario: The 409 body has exactly the documented keys
- **WHEN** an Add is rejected with `TOPIC_NAME_ACTIVE`
- **THEN** the body is `{ "error": { "category": "precondition_failed", "code": "TOPIC_NAME_ACTIVE", "message": "<text>", "conflictingTopicId": "<uuid>", "conflictingName": "Safety", "correlationId": "<uuid>" } }` with header `Cache-Control: no-store`
- **AND** `error` has exactly the keys `category`, `code`, `message`, `correlationId`, `conflictingTopicId`, `conflictingName` (no `field`), and the submitted name appears nowhere in the body

#### Scenario: A name matching only an archived topic is accepted
- **WHEN** a facilitator adds a topic whose name matches only an archived topic of the team
- **THEN** the response is `201 Created`

#### Scenario: A matching prompt with a different name is accepted
- **WHEN** a facilitator adds a topic whose prompt equals an active topic's prompt but whose name differs
- **THEN** the response is `201 Created`

#### Scenario: Names that are not equal after trim and lowercase are accepted (known limitation)
- **WHEN** a facilitator adds "Equipe" where "Équipe" is active, "A  B" (two spaces) where "A B" is active, or an NFD form where the NFC form is active
- **THEN** the response is `201 Created`
- **AND** this is the recorded known limitation that look-alike names are not caught (see proposal, Known limitations)

#### Scenario: An application administrator has no exemption
- **WHEN** an `application_admin` adds a topic whose name duplicates an active topic, with or without an extra body field such as `force: true`
- **THEN** the response is `409 Conflict` with `TOPIC_NAME_ACTIVE`

#### Scenario: Concurrent adds of the same name produce one topic
- **WHEN** two requests adding names that match after normalisation (for example "Safety" and "safety ") are submitted concurrently to the same team
- **THEN** exactly one responds `201 Created` and the other `409 Conflict` with `TOPIC_NAME_ACTIVE`
- **AND** the team has one active topic of that name

#### Scenario: Rejection spends rate-limit budget
- **WHEN** a request is rejected with `TOPIC_NAME_ACTIVE`
- **THEN** it has consumed one unit of the shared topic-write budget, as any other 4xx after the limiter does

### Requirement: Concurrent Add Custom Topic requests against the same team never collide on displayOrder
When two or more requests to add a custom topic to the same team are processed concurrently, the `displayOrder` computation and the topic insert SHALL be serialized per team, using a mechanism that defers the second request's `displayOrder` read until after the first request's insert has committed — not merely a row lock re-checked against a pre-existing snapshot — so that no two topics ever created for the same team are assigned the same `displayOrder`, and neither request SHALL fail with an unhandled server error as a result of the collision.

**Implementation note:** Serialization is achieved via a per-team Postgres advisory transaction lock (`pg_advisory_xact_lock(hashtext(teamId))`), acquired before the `MAX(display_order)` read, inside the same transaction as the topic `INSERT`.

#### Scenario: Two concurrent valid requests against the same unlocked team each receive a distinct displayOrder
- **WHEN** two valid Add Custom Topic requests against the same unlocked team are submitted concurrently
- **THEN** both topics are created successfully, each with `201 Created`
- **AND** each is assigned a distinct `displayOrder`
- **AND** neither request fails with an unhandled server error

### Requirement: A successful Add Custom Topic write is audited in the same transaction as the insert
Every accepted `POST /api/v1/teams/:teamId/topics` request SHALL write a row to `audit_log` (`operation = 'topic.custom_added'`) in the same database transaction as the topic `INSERT`. The audit row SHALL carry `actor_user_id`, `actor_global_role`, `actor_ip`, `team_id`, and `metadata` including at minimum the created topic's `topic_id`. `actor_global_role` SHALL record the caller's actual role (`facilitator` or `application_admin`), so an administrator's add is distinguishable from a facilitator's in the audit trail. This closes the non-repudiation gap that the standing, org-wide facilitator model would otherwise leave on the success path — under that model, any facilitator or application administrator, with no requirement of ever having run a session for the team, can trigger this write, and `created_at` alone does not answer who did so.

#### Scenario: A successful creation writes an audit_log row alongside the topic
- **WHEN** a standing facilitator successfully creates a custom topic for an unlocked team
- **THEN** an `audit_log` row with `operation = 'topic.custom_added'`, the correct `team_id`, and `metadata.topic_id` matching the created topic is written in the same transaction as the topic `INSERT`

#### Scenario: An administrator's creation is audited with the administrator role
- **WHEN** an `application_admin` successfully creates a custom topic for an unlocked team
- **THEN** exactly one `audit_log` row with `operation = 'topic.custom_added'` and `actor_global_role = 'application_admin'` is written in the same transaction as the topic `INSERT`

#### Scenario: A rejected request writes no success audit row
- **WHEN** an Add Custom Topic request is rejected by any check (identity/role, team existence, the lock, or body validation)
- **THEN** no `audit_log` row with `operation = 'topic.custom_added'` is written
