## MODIFIED Requirements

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
