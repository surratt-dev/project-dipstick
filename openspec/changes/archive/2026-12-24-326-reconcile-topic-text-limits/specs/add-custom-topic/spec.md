## MODIFIED Requirements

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

#### Scenario: Duplicate prompts are not rejected
- **WHEN** a request submits a `prompt` identical to an existing topic's prompt for the same team
- **THEN** the topic is created successfully as a distinct record; prompt uniqueness is not enforced
