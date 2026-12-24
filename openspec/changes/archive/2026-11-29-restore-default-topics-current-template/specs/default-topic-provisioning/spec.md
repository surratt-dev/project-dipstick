## MODIFIED Requirements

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
