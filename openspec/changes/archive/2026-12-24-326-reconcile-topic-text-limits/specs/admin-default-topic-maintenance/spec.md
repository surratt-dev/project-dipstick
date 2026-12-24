## ADDED Requirements

### Requirement: Template limits never exceed the team limits, per field, in the same unit

For each of `name`, `prompt` and `first_session_description`, the maximum accepted for a template topic SHALL be less than or equal to the maximum accepted when a team adds a topic, both counted in Unicode code points after trim. The template values are those of the "limits remain constants in code" requirement of this spec (the single place that lists them); the team values are `TEAM_TOPIC_LIMITS` in `packages/shared` (currently 100 / 500 / 800). Both sets are defined once in `packages/shared/src/types/topic-limits.ts` (`TEMPLATE_TOPIC_LIMITS`, `TEAM_TOPIC_LIMITS`) and consumed by the maintenance validator, the team Add validator, and the `limits` object returned to the admin screen. Template stays stricter than team for name and prompt by design. Any text a template topic can legally hold SHALL be accepted by team Add, by copy-on-create and assign-defaults, and by restore. The invariant is enforced by a unit test beside the shared constants (`packages/shared`), which SHALL fail if any template maximum exceeds its team maximum. A search of the topic validators, message builders and the Add form (`topic-field-validation.ts`, `default-topic-validation.ts`, `restore-wording.ts`, the Add validation in `routes/topics.ts`, `addCustomTopic.ts`, `AddCustomTopicForm.tsx`) SHALL find no numeric literal for a team text limit (100, 500, 800), other than the annotation limit (500, UTF-16) and the 2x paste bound. The admin write routes SHALL accept a maximal template body (60, 400 and 800 astral code points sent as JSON `\u` escapes, about 15.1 KB) within their request body limit.

#### Scenario: Invariant holds for every field
- **WHEN** the shared constants are compared field by field
- **THEN** each template maximum is less than or equal to the team maximum

#### Scenario: The invariant test can fail
- **WHEN** the template description maximum is raised to 801 while the team maximum stays 800
- **THEN** the invariant test fails

#### Scenario: The admin limits payload comes from the constant
- **WHEN** the admin list is read
- **THEN** `limits.nameMax` equals the template `name`, `limits.promptMax` the template `prompt`, and `limits.descriptionMax` the template `description` maximum

#### Scenario: A maximal escaped template body is accepted
- **WHEN** an administrator creates and patches a template topic with a 60-code-point name, 400-code-point prompt and 800-code-point description, all astral and sent as escaped JSON
- **THEN** each request is accepted (not `413`)

#### Scenario: A description of exactly 800 code points is accepted by maintenance
- **WHEN** an administrator saves a first-session description of exactly 800 code points
- **THEN** it is accepted and stored trimmed, as before
