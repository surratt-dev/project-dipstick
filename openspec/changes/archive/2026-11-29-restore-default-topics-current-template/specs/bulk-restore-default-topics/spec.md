## MODIFIED Requirements

### Requirement: An archived default whose name matches an active topic is skipped and reported, never duplicated

An archived default SHALL be skipped, and reported in `skipped` with reason `NAME_ACTIVE`, when its name matches, after `trim()` then `toLowerCase()` (no locale argument), the name of an active topic of the team or of an archived default restored earlier in the same batch. Names are compared by the value the topic will carry after restore: for a default linked to an ACTIVE template topic, the template's current name; otherwise (retired template, unlinked row) the team row's own name; `is_default` remains the only marker of a default. Prompts are not compared. Skipped topics SHALL remain archived and unchanged. This `trim().toLowerCase()` comparison uses the same shared normalizer (`normalizeTopicNameForMatch`) that Add and single restore use, through the shared finder, to reject with `409 TOPIC_NAME_ACTIVE` (see `add-custom-topic`, `restore-topic`). Bulk does not call that finder: it keeps its own sequential seen-set, and the parity scenario below guards against the two drifting. Bulk differs from the other doors in its outcome, which stays skip-and-report with reason `NAME_ACTIVE` (never an error response, no override for any role). The skip reason stays `NAME_ACTIVE` (the response is extended additively, see "The response reports actual outcomes") and is never unified with the `TOPIC_NAME_ACTIVE` error code of the other two doors. It is a duplicate-prevention rule, not an identity check or a uniqueness guarantee, and the template-based `defaultTopicsNotActive` and the client-side `findDuplicate` hint SHALL NOT be used to decide bulk availability. Evaluation SHALL be sequential in restore order, so of two archived defaults sharing one name at most one, the first in restore order, is restored; for several archived rows linked to one template default, the winner is the lowest prior `display_order`, then lowest `id`. Restore order is `display_order` then `id`, so the duplicate-linked winner and the "earlier in restore order" winner are the same row. A skipped entry's `name` field is the name applied (the template name for a linked default), not the archived row's name.

#### Scenario: A name already active is skipped
- **WHEN** the archived default "Code Quality" exists and an active topic named "code quality " (trailing space, different case) exists
- **THEN** "Code Quality" is not restored and appears in `skipped` with reason `NAME_ACTIVE`, and it remains archived

#### Scenario: Two archived defaults share one name
- **WHEN** two archived defaults are named "Delivery" and "delivery" and neither name is active
- **THEN** exactly the one earlier in restore order is restored and the other is skipped with `NAME_ACTIVE`

#### Scenario: Case and Unicode forms are distinct by decision
- **WHEN** an archived default is named "Équipe" and an active topic is named "equipe", or the two differ only by NFC versus NFD form
- **THEN** they are different names and the archived default is restored (the rule is `trim().toLowerCase()` with no locale or normalization form, a recorded decision)

#### Scenario: Blank-named legacy defaults
- **WHEN** an archived default has a blank or whitespace-only name
- **THEN** it is restored unless an earlier row in the same batch has the same normalized (empty) name, in which case it is skipped with `NAME_ACTIVE`

#### Scenario: Winner among same-named archived defaults ignores history
- **WHEN** two same-named archived defaults exist and the later one in restore order has votes
- **THEN** the earlier one in restore order is restored regardless of history

#### Scenario: Skipping is an outcome, not a failure
- **WHEN** some archived defaults are skipped and others restored
- **THEN** the response is `200 OK` with both arrays populated and the transaction commits

#### Scenario: Bulk and Add or single restore agree on the same name pairs
- **WHEN** the same name pairs ("Safety"/"safety", " Safety "/"Safety", "Safety"/"Safety " , "Équipe"/"Equipe", NFC/NFD, empty/empty) are run through bulk restore, Add and single restore
- **THEN** each pair is a duplicate in all three or in none (bulk reports `NAME_ACTIVE`, the others `TOPIC_NAME_ACTIVE`)

#### Scenario: Bulk concurrent with Add of a same-named topic
- **WHEN** a bulk restore and an Add of a name matching an archived default are submitted concurrently
- **THEN** the team ends with one active topic of that name: either the default is restored and the Add is rejected `TOPIC_NAME_ACTIVE`, or the Add succeeds and the default is skipped with `NAME_ACTIVE`

#### Scenario: A renamed template default is compared under its new name
- **GIVEN** an archived "Pawns" whose template default is now "Delivery" and an active team topic "delivery"
- **WHEN** bulk restore runs
- **THEN** the row is skipped with `NAME_ACTIVE`, reported under the name "Delivery", and remains archived and unchanged

#### Scenario: Duplicate linked rows
- **GIVEN** two archived rows linked to one template default
- **WHEN** bulk restore runs
- **THEN** the lowest prior `display_order` (then lowest id) is restored and the other is skipped `NAME_ACTIVE`

#### Scenario: Two templates renamed to one name
- **GIVEN** two archived rows linked to different template defaults that now share a name
- **WHEN** bulk restore runs
- **THEN** the earlier in restore order is restored and the second is skipped `NAME_ACTIVE` under the template name

### Requirement: The response reports actual outcomes

A `200` response SHALL have the shape `{ restored: [{topicId, name, displayOrder, changedFields, wordingSource?}], skipped: [{topicId, name, reason}] }` (`changedFields` (required) and `wordingSource` (optional, present only for default topics) as defined in `restore-at-current-default-wording`, replacing the earlier `{topicId, name, displayOrder}` entry shape, which is superseded rather than kept alongside; skipped entries carry no signal fields; `topic.defaults_restored` audit metadata carries `changed_fields` as an object mapping restored topic id to an array of field names, names only), where `reason` is currently only `NAME_ACTIVE` (a new reason is an additive change; clients SHALL tolerate an unknown reason), `restored` is ordered by `displayOrder`, and `skipped` is ordered by the restore-order sort (prior `display_order` ascending, then `id` ascending). It SHALL be computed from what the transaction did, not from any client-supplied list.

#### Scenario: A topic restored singly between preview and confirm
- **WHEN** one of the previewed defaults is restored individually before the bulk request is processed
- **THEN** the response is `200 OK` and that topic is absent from `restored`

#### Scenario: The restored entries carry the wording signal
- **WHEN** bulk restore restores a linked default whose template prompt changed and an unlinked default
- **THEN** the first entry has `changedFields: ["prompt"]` and `wordingSource: "current_default"`, and the second has `changedFields: []` and `wordingSource: "team_copy"`
