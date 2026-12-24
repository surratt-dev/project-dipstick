# restore-at-current-default-wording

## Purpose

Restoring an archived default topic (single TOPIC-005 or bulk) returns it at the current template wording (FR-8.6a): name, prompt and first-session description come from the active template topic; annotation and link are kept. Defines the reporting fields (`changedFields`, `wordingSource`, TOPIC-002 `appliedName`), the active-name rule on the applied name, the team-copy fallback for retired, missing, unlinked and anomalous template rows, consistent template reads, and the administrator-facing #216 statements.

## Requirements

### Requirement: Restoring a default topic sets it to the current template wording (FR-8.6a)
When a team restores an archived default topic (single or bulk) whose `template_topic_id` points at an ACTIVE template topic, the system SHALL set the team topic's `name`, `prompt` and first-session description to the template's values (name and prompt as the trimmed template values, the first-session description as stored; see the next requirement for the comparison) as read inside the restore transaction (after the team advisory lock), in the same UPDATE that makes it active. The system SHALL NOT offer any setting, flag, parameter or role that keeps the team's earlier wording. The team's annotation, annotation provenance and `template_topic_id` SHALL be left untouched (no annotation check or flag is produced). `vote_type` is immutable on the template and SHALL be left unchanged. `display_order` behaviour is unchanged from today: single restore appends at MAX+1, bulk restores in prior-order sequence; `status`, `archived_at`, `restored_at` and `restored_by` transition as today. Restore only ever acts on an ARCHIVED row: restoring an already-active topic SHALL keep answering `422 TOPIC_ALREADY_ACTIVE` with no overwrite, and bulk never selects active rows. A template description of up to 800 code points SHALL restore successfully and SHALL NOT cause the `anomalous` fallback (defined in the next requirement). Restore applies to single and bulk alike, and `restore-topic` and `bulk-restore-default-topics` are affected only through this requirement (they carry no limit text). A team's copy of a default is non-editable in name, prompt, vote type and description (assumption A1); if a team-side edit capability is ever proposed, this requirement SHALL be revisited before it ships.

#### Scenario: Edited template is applied on single restore
- **GIVEN** a team archived its default "Pawns" and an administrator has since changed the template default's name, prompt and first-session description
- **WHEN** a standing facilitator restores the archived topic
- **THEN** the topic is active with the template's current name, prompt and description
- **AND** its annotation, annotation provenance and `template_topic_id` are unchanged

#### Scenario: Edited template is applied on bulk restore
- **GIVEN** several archived linked defaults whose template rows have been edited
- **WHEN** a facilitator bulk restores
- **THEN** every restored row equals its template row in name, prompt and first-session description

#### Scenario: Already-active topic is not overwritten
- **GIVEN** an active linked default whose template wording has since changed
- **WHEN** a stale client restores it again
- **THEN** the response is the existing `422 TOPIC_ALREADY_ACTIVE` and name, prompt and description are unchanged

#### Scenario: No opt-out exists
- **WHEN** a restore request carries body field `keepWording: true`, or header `X-Keep-Wording: 1`, or is made by an `application_admin`
- **THEN** the outcome of each is identical to the baseline request

#### Scenario: An 800-code-point description restores exactly
- **GIVEN** an archived linked default whose template description is 800 code points
- **WHEN** it is restored, singly and in bulk (one scenario each)
- **THEN** the restore succeeds, the stored description equals the template's, `appliedDescription` equals it exactly, and `wordingSource` is `current_default`
- **AND** no `anomalous` warning is logged

#### Scenario: A padded template name or prompt restores trimmed
- **GIVEN** a template row whose name and prompt carry leading and trailing spaces (inserted directly in the database: the admin path trims, and the database has no CHECK, so only a direct insert can create such a row)
- **WHEN** the linked team topic is restored, singly and in bulk
- **THEN** the team topic's name and prompt are the trimmed values

#### Scenario: An emoji-heavy template prompt is not anomalous
- **GIVEN** a template prompt of 400 emoji (800 UTF-16 units)
- **WHEN** a linked topic is restored, singly and in bulk
- **THEN** the template wording is applied, `wordingSource` is `current_default`, and no `anomalous` warning is logged

#### Scenario: A template row within the old template limits is never newly anomalous
- **GIVEN** the seeded template rows of migrations 4 and 11 (names of at most 36 and prompts of at most 61 characters)
- **WHEN** they are classified
- **THEN** none is `anomalous`

### Requirement: A restore reports which fields changed, by name only
Each restored topic in a `200` response SHALL carry `changedFields`, an array of the fields among `name`, `prompt` and `firstSessionDescription` whose stored value differed from the applied value before the restore (empty when none), always present, with the same names on single and bulk. For `name` and `prompt` the comparison SHALL be exact string equality between the **trimmed** template value (the value restore writes) and the team topic's stored value, with no case folding; so a template value of "pawns " against a stored "Pawns" is a change (case differs), while a template value of "Pawns " against a stored "Pawns" is NOT a change. A difference that is whitespace alone (the old example's trailing space) is no longer a change; only a difference that survives trimming (such as case) is. The description is compared as stored, untrimmed, because it is written as stored. A NULL and an empty-string description are both "no description" and are not a change. For a default topic (`is_default = true`) the response SHALL carry `wordingSource` of `current_default` (linked to an ACTIVE template) or `team_copy` (fallback; this includes the `anomalous` case); `wordingSource` SHALL be absent for a custom topic. `anomalous` is the case where the linked, active template row fails the template field rules (name and prompt: non-empty after trim and within the TEAM limits in code points, the question being whether the team side would accept the text; description: within its limit of 800 code points after trim): restore then falls back to the team's own copy, the response carries `wordingSource: team_copy`, and a warning is logged with field names only. Skipped entries carry no signal fields. Responses SHALL NOT add any topic text beyond the `name` already returned. `topic.restored` audit metadata SHALL be `{topic_id, changed_fields: [<names>]}` with `changed_fields` always present (`[]` when none); `topic.defaults_restored` metadata SHALL carry `changed_fields` as an object mapping each restored topic id to its array of names, for example `{"<topicId>": ["prompt"]}`, omitting ids whose array is empty. Audit rows and logs SHALL contain field names only, never topic text.

#### Scenario: Nothing changed
- **WHEN** a linked default is restored and the template equals the team copy
- **THEN** `changedFields` is `[]` and `wordingSource` is `current_default`

#### Scenario: Case-only change counts
- **WHEN** the template name is "pawns" and the team copy is "Pawns"
- **THEN** `changedFields` includes `name`

#### Scenario: NULL versus empty description
- **WHEN** the team copy description is NULL and the template description is the empty string
- **THEN** `changedFields` does not include `firstSessionDescription`

#### Scenario: Custom topic
- **WHEN** an archived custom topic is restored
- **THEN** `wordingSource` is absent and `changedFields` is `[]`

#### Scenario: Audit carries no text
- **WHEN** any restore changes wording
- **THEN** a test scanning the audit row's metadata for the seeded name, prompt and description text finds none, and finds only ids and field names

#### Scenario: A trimmed-only difference is no change
- **GIVEN** a team topic whose name equals the template's name after trim (the template value has a trailing space)
- **WHEN** it is restored
- **THEN** `changedFields` does not list `name`

#### Scenario: The preview applies the trimmed name
- **GIVEN** a template row whose name has trailing spaces
- **WHEN** the TOPIC-002 read returns `appliedName`
- **THEN** `appliedName` is the trimmed name

#### Scenario: Restore leaks no description text
- **GIVEN** a template description containing a distinctive string
- **WHEN** it is restored (single and bulk)
- **THEN** no log line and no audit row payload contains that string

#### Scenario: An anomalous template row falls back observably
- **GIVEN** a linked active template row whose name is blank after trim
- **WHEN** it is restored
- **THEN** `wordingSource` is `team_copy` and a warning without topic text is logged

### Requirement: Active-name uniqueness is evaluated on the name the topic will carry
The active-name rule SHALL be evaluated on the template name for a linked default restored at current wording, after `normalizeTopicNameForMatch`, inside the per-team advisory lock. A template row whose name is blank or whitespace-only (or otherwise fails the team-side validation, see the fallback requirement) is treated as unusable and never evaluated: that row restores as the team copy. A single restore that collides SHALL answer `409 TOPIC_NAME_ACTIVE` with the archived row unchanged (name, prompt, status, `updated_at`) and no audit row, and, when the name the topic would carry (`<template name>`) differs from the clicked row's name, the message SHALL be `"<template name>" (restoring "<clicked name>") is already in use by an active topic. Archive that topic first, or leave this one archived.`; when the two are equal (a custom or unlinked topic, or an unrenamed linked default) the message SHALL be the unchanged legacy text. A bulk restore SHALL skip the colliding row with reason `NAME_ACTIVE`, reporting the template name in the entry's `name`. When a team holds several linked rows for one default, or two linked templates now share a name, the winner is the earlier in restore order (prior `display_order`, then id; these are the same order), the others collide and stay archived and unchanged. A renamed template row SHALL rename the team row on restore; this is the sanctioned exception to "team topic names do not change".

#### Scenario: Renamed template without collision
- **GIVEN** the template default "Pawns" was renamed "Delivery" and no active team topic is named "Delivery"
- **WHEN** the team's archived "Pawns" is restored
- **THEN** the team topic is active and named "Delivery"

#### Scenario: Renamed template with collision (single)
- **GIVEN** an active team topic named "delivery"
- **WHEN** the archived "Pawns" (template now "Delivery") is restored singly
- **THEN** the response is `409 TOPIC_NAME_ACTIVE` with the message above, and the archived row keeps its name, prompt, status and `updated_at`, and no audit row is written

#### Scenario: Renamed template with collision (bulk)
- **WHEN** the same row is bulk restored
- **THEN** it appears in `skipped` with `NAME_ACTIVE` and name "Delivery", and remains archived and unchanged

#### Scenario: Duplicate linked rows
- **GIVEN** two archived rows linked to one template default
- **WHEN** bulk restore runs
- **THEN** the one with the lowest prior `display_order` (then lowest id) is restored and the other is skipped `NAME_ACTIVE`

#### Scenario: Two templates renamed to one name
- **GIVEN** two archived rows linked to different template defaults that now share a name
- **WHEN** bulk restore runs
- **THEN** the earlier in restore order is restored and the second is skipped `NAME_ACTIVE` with the template name

### Requirement: Retired, missing and unlinked defaults restore the team's own copy
When the linked template topic is archived or does not exist (or is not in the template team, including a team row whose `template_topic_id` points at another real team's topic: no foreign text is copied), or the team default row has no `template_topic_id`, or the template row is anomalous (name or prompt blank after trim or over the TEAM limit in code points (100 / 500, from the shared constants), or description over 800 code points after trim (null is valid); the team limits are used because the question is whether the team side would accept the text; one operator warning with the template topic id and a reason code, never text), restore SHALL leave the team's name, prompt and description unchanged, SHALL report `wordingSource: "team_copy"` and `changedFields: []`, and SHALL NOT match by name. Single restore on such a row's own id succeeds; bulk restores unlinked `is_default` rows as is. TOPIC-005 called with a template topic id SHALL keep answering the existing team-scoped 404 and create no row. A custom (non-default) archived topic SHALL NOT cause the template to be read.

#### Scenario: Retired template
- **GIVEN** the linked template default is archived
- **WHEN** the team's archived copy is restored singly
- **THEN** it is restored unchanged with `wordingSource: "team_copy"`

#### Scenario: Missing template row
- **GIVEN** `template_topic_id` points at a row that does not exist or is not in the template team
- **WHEN** the team's archived copy is restored
- **THEN** it is restored unchanged with `team_copy`, as for a retired template

#### Scenario: Unlinked default
- **GIVEN** an archived `is_default` row with NULL `template_topic_id` whose name matches a template default
- **WHEN** it is restored
- **THEN** it is restored unchanged with `team_copy`, and no name matching occurred

#### Scenario: Template id on the single endpoint
- **WHEN** TOPIC-005 is called with a template topic id
- **THEN** the response is the existing 404 and no row is created

### Requirement: Restore reads the template consistently, writes only the real team, and never alters sessions
Restore SHALL read the linked template rows inside the team transaction (READ COMMITTED) after taking the team advisory lock, with one plain `SELECT` (no `FOR SHARE`, no sentinel advisory lock, so no lock wait on the template) of the explicit columns `id, name, prompt, first_session_description`, restricted to `team_id` equal to the bound `DEFAULT_TOPICS_TEAM_ID` constant (never request, team-row or linked-row data) and `status = 'active'`; a single statement is one snapshot, so a whole version of each row is seen. The annotation and annotation provenance of a template row SHALL NOT be read. The SELECT and the restore UPDATE SHALL be separate statements (the UPDATE carries the values as parameters and does not reference the sentinel), so the #216 structural writer test passes unchanged. Any error or timeout on the template read SHALL abort the restore (single: error response; bulk: rolls back every row) and SHALL NOT fall back to the team copy; single restore's error path applies the timing floor. A successful restore SHALL set `updated_at = now()` when name, prompt or description changed, and leave it unchanged on 409 and on skips. Restore SHALL write only the acting team's `topics` rows and SHALL NOT write any template row. A bulk restore SHALL be all-or-nothing in one transaction: any error rolls back every row, and a skip is an outcome, not an error. The 409 message and the skipped-entry names are response-only: no request log, error log or audit row records them. Past and in-progress `session_topics` snapshots (name, prompt, annotation) SHALL be unchanged by a restore, including a topic being revealed, and no session view payload SHALL carry `changedFields` or `wordingSource`. The #188 template-team guard, the #216 structural writer test, the customization lock (which applies to `application_admin` on restore too), authorization, CSRF, rate limits, timing floor and cross-team isolation SHALL be unchanged.

#### Scenario: Template read error fails closed
- **WHEN** the template SELECT errors during a single or bulk restore
- **THEN** the restore returns an error, no team row changes (bulk: none of them), and the result is never a `team_copy` restore

#### Scenario: Link to another real team's topic
- **GIVEN** an archived default whose `template_topic_id` points at an active topic of a different real team
- **WHEN** it is restored
- **THEN** it restores as `team_copy` with its own name, prompt and description, and no text from the other team is copied

#### Scenario: Concurrent template edit
- **WHEN** a harness alternates the template row between two known versions while restores read it
- **THEN** each restored row equals exactly one of the two versions (a real-Postgres integration test; one version is read whole, never a mix)

#### Scenario: Snapshots untouched
- **GIVEN** a completed session and an in-progress session each snapshotting the topic
- **WHEN** the topic is restored at new wording
- **THEN** both `session_topics` snapshots are identical to before, and session view payloads contain none of the signal fields

#### Scenario: Guards unchanged
- **WHEN** restore runs for a locked team, for the template team id, or by a team member
- **THEN** the responses are the existing `409 TOPIC_CUSTOMIZATION_LOCKED`, `404 TEAM_NOT_FOUND` and `403` respectively, and no template row is written

### Requirement: TOPIC-002 reports the name a restore would apply
`GET /api/v1/teams/:teamId/topics/all` SHALL add a required string `appliedName` to each ARCHIVED entry: for an `is_default` row linked to an ACTIVE, valid template topic, the template's current name; otherwise the row's own `name`. It is read with the same constant-sentinel, explicit-column, read-only query constraints as restore, and carries no other template text. The Topic Management screen SHALL use `appliedName` (not `name`) for the bulk restore preview, `canBulkRestore`, the confirm dialog and refetch-failed messages, so the client preview and the server plan use the same names.

#### Scenario: Renamed template
- **GIVEN** an archived linked default named "Pawns" whose template is now "Delivery"
- **WHEN** TOPIC-002 is read
- **THEN** the archived entry has `name: "Pawns"` and `appliedName: "Delivery"`

#### Scenario: Custom or unlinked archived topic
- **WHEN** TOPIC-002 lists an archived custom topic or an unlinked default
- **THEN** its `appliedName` equals its `name`

### Requirement: Administrator-facing #216 statements describe restore propagation
`SCOPE_STATEMENT` and `RENAME_NOTICE` returned on every template write SHALL state that existing teams keep their active topics but pick up the new wording (and a new name) when they restore the topic from their archive. They SHALL NOT say that existing teams are not affected. Text is PROVISIONAL pending Facilitator and product-owner sign-off (design D21).

#### Scenario: Statements on a template write
- **WHEN** an administrator edits or renames a template topic
- **THEN** the response carries the updated statements and the exact-text tests pin the new text
