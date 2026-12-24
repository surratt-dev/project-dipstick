## MODIFIED Requirements

### Requirement: Single restore rejects an archived topic whose name duplicates an active topic

`POST /api/v1/teams/:teamId/topics/:topicId/restore` SHALL reject restoring an archived topic whose name, after `trim()` and `toLowerCase()` (no locale argument; `normalizeTopicNameForMatch`), equals the name of any ACTIVE topic of the same team (for a default linked to an ACTIVE template topic, the name evaluated is the template's current name, the name the topic will carry after restore, not the archived row's own name; see `restore-at-current-default-wording`), with `409 Conflict`, reason code `TOPIC_NAME_ACTIVE`, in the house error envelope (`buildErrorEnvelope`, category `precondition_failed`, with `correlationId`, header `Cache-Control: no-store`, identical in shape for every role) with the message `"<template name>" (restoring "<clicked name>") is already in use by an active topic. Archive that topic first, or leave this one archived.` (this form is used when the name the topic will carry differs from the clicked row's name; when the two are equal, whether a custom or unlinked topic or an unrenamed linked default, the message is the unchanged wording `An active topic with this name already exists.`) and with `conflictingTopicId` and `conflictingName` as additional keys inside `error` (the conflicting active topic's stored name; a string, possibly empty for a legacy blank name, never null). The topic SHALL remain archived and unchanged; no `restored_at`/`restored_by` is set, `updated_at` is unchanged, no `display_order` is consumed, and no `audit_log` row is written (a name conflict is a validation outcome, not an access-control event; no log line is required or asserted, and any log SHALL NOT contain the restored topic's name or the conflicting name; when the rate limiter is unavailable the existing fail-closed `503` applies, never `409`). The comparison SHALL run inside the per-team advisory transaction lock before the append position is computed, against active topics only (a name matching another archived topic is not a conflict). When several active topics match, the lowest `display_order`, then lowest `id`, is named. No parameter, header, body field, role (including `application_admin`) or setting SHALL change this outcome. Concurrent restores or adds whose names match after normalisation SHALL yield exactly one success. Once the active topic is archived (or otherwise no longer matches), retrying the same restore succeeds.

#### Scenario: Restoring a topic whose name matches an active topic is rejected
- **WHEN** a facilitator restores an archived topic named "Pairing" while "pairing" is active in the same team
- **THEN** the response is `409 Conflict` with `TOPIC_NAME_ACTIVE`, `conflictingName: "pairing"` and the active topic's id as `conflictingTopicId`
- **AND** the archived topic is still `archived` with `restored_at` unset, and no `topic.restored` row is written

#### Scenario: Archiving the active topic then retrying succeeds (swap)
- **WHEN** after that rejection the facilitator archives the active "pairing" topic and restores "Pairing" again
- **THEN** the second restore responds `200 OK`

#### Scenario: An administrator has no exemption
- **WHEN** an `application_admin` restores such a topic, with or without an extra body field such as `force: true`
- **THEN** the response is `409 Conflict` with `TOPIC_NAME_ACTIVE`

#### Scenario: Two archived topics with the same name restored in turn
- **WHEN** two archived topics share a name and the first is restored, then the second
- **THEN** the second is rejected with `TOPIC_NAME_ACTIVE`

#### Scenario: A blank-named legacy topic conflicts with a blank-named active topic
- **WHEN** a facilitator restores an archived topic whose name is blank while an active topic with a blank name exists
- **THEN** the response is `409 Conflict` with `TOPIC_NAME_ACTIVE` and `conflictingName: ""` (an empty string, not null)
- **AND** the client renders the conflicting topic as "a topic with no name"

#### Scenario: Concurrent restores of the same topic
- **WHEN** two restores of the same archived topic are submitted concurrently
- **THEN** exactly one responds `200 OK` and the other `422 TOPIC_ALREADY_ACTIVE`, never `409 TOPIC_NAME_ACTIVE`

#### Scenario: Concurrent restores of two same-named archived topics
- **WHEN** restores of two archived topics sharing a normalized name are submitted concurrently to the same team
- **THEN** exactly one responds `200 OK` and the other `409 Conflict` with `TOPIC_NAME_ACTIVE`

#### Scenario: Concurrent single restore and bulk restore of the same-named default
- **WHEN** a single restore and a bulk restore of an archived default of one name are submitted concurrently
- **THEN** the team ends with one active topic of that name: the single restore may succeed and bulk skips it with `NAME_ACTIVE`, or bulk restores it and the single restore is rejected `TOPIC_NAME_ACTIVE`

#### Scenario: Remove takes the same per-team lock
- **WHEN** an archive (Remove) of the conflicting active topic and a restore of the same-named archived topic run concurrently
- **THEN** they are serialized by the per-team advisory lock, so the restore sees either the topic still active (rejected) or already archived (succeeds), never a state with two active topics of that name

#### Scenario: Concurrent restore and add of one name
- **WHEN** a restore of an archived "Safety" and an add of "safety" are submitted concurrently to the same team
- **THEN** exactly one succeeds and the other responds `409 Conflict` with `TOPIC_NAME_ACTIVE`

#### Scenario: A renamed template default collides under its new name
- **GIVEN** the template default "Pawns" was renamed "Delivery" and "delivery" is active in the team
- **WHEN** a facilitator restores the team's archived "Pawns"
- **THEN** the response is `409 Conflict` with `TOPIC_NAME_ACTIVE`, the message reads `"Delivery" (restoring "Pawns") is already in use by an active topic. Archive that topic first, or leave this one archived.`, and the archived row keeps its name, prompt and status

### Requirement: A successful restore preserves prior archive provenance and sets its own provenance, audited in the same transaction

Every accepted `POST /api/v1/teams/:teamId/topics/:topicId/restore` request SHALL, in the same database transaction, set `topics.restored_at` to the current time and `topics.restored_by` to the acting user's ID, SHALL leave `topics.archived_at` and `topics.archived_by` unchanged from their prior values, and SHALL write a row to `audit_log` (`operation = 'topic.restored'`) carrying `actor_user_id`, `actor_global_role`, `actor_ip`, `team_id`, and `metadata` including at minimum the restored topic's `topic_id` and `changed_fields` (an array of the names among `name`, `prompt`, `firstSessionDescription` that the restore changed, always present, `[]` when none, including for custom and fallback restores; field names only, never topic text). A request rejected under the customization lock SHALL be audited via the same shared `operation = 'topic.write_denied_locked'` event this capability's sibling write endpoints already use for lock denials, not a new per-endpoint operation name.

#### Scenario: A successful restore records who and when, without disturbing archive provenance
- **WHEN** a standing facilitator successfully restores a topic that was previously archived by a different user
- **THEN** the topic's `restoredAt` matches the transaction's commit time and `restoredBy` matches the acting facilitator's user ID
- **AND** the topic's `archivedAt`/`archivedBy`, from the prior archive, are unchanged
- **AND** an `audit_log` row with `operation = 'topic.restored'` and matching `team_id`/`metadata.topic_id` is written in the same transaction

#### Scenario: A lock-denied restore attempt is audited under the shared denial operation
- **WHEN** a restore request is rejected with `409 Conflict` under the customization lock
- **THEN** an `audit_log` row with `operation = 'topic.write_denied_locked'` is written before the response is sent
- **AND** no `audit_log` row with `operation = 'topic.restored'` is written

#### Scenario: A rejected request other than a lock denial writes no restore audit row
- **WHEN** a restore request is rejected by identity/role, team existence, topic existence, or topic status
- **THEN** no `audit_log` row with `operation = 'topic.restored'` is written
- **AND** the topic's `restored_at`/`restored_by` remain unset

#### Scenario: The audit row carries changed field names and no text
- **WHEN** a restore of a linked default changes the prompt
- **THEN** the `topic.restored` row's metadata is `{topic_id, changed_fields: ["prompt"]}` and contains no topic text
