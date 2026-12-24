## ADDED Requirements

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
