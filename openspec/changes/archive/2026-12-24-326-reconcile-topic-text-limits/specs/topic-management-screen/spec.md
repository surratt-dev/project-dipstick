## MODIFIED Requirements

### Requirement: The add form collects name, prompt, vote type, and an optional description with copy that promises no in-session display

The add form SHALL contain, in this order:

- **Name** (required), helper text exactly "A short label for this screen and trend views." Limit 100 characters.
- **Prompt** (required), helper text exactly "The question you'll read aloud for people to vote on." Limit 500 characters.
- **Vote type** (required): a radio group with **no option selected by default**, preceded by the group helper text exactly "You can't change the vote type after the topic is created. Changing it later means removing this topic and adding a new one, which starts a new trend." Each option SHALL show its label and explanation exactly:
  - "Finger Voting": "Everyone shows 1 to 4 fingers, where 1 is poor and 4 is good. There's no middle option, so people have to lean one way."
  - "Roman Voting": "Thumbs up or thumbs down. Use it for yes-or-no questions."
  - "Modified Roman Voting": "Thumbs up, sideways, or down. Use it for whether something is getting better, staying the same, or getting worse."
- **Description**, labelled exactly "Description (optional, shown on this screen only)", helper text exactly "Engineers won't see this during sessions. Use it as a note for whoever facilitates this team. A team definition is the place to explain what this topic means for this team." Limit 800 characters.

Limits SHALL come from the shared team limits constant (`TEAM_TOPIC_LIMITS`), not duplicated in the screen, and SHALL be counted in Unicode code points after trim, the same unit the server uses. The counter and the over-limit check SHALL both count after trim, so trailing spaces never push a value over. Each field SHALL set a `maxLength` of exactly twice its limit (a code point is at most 2 UTF-16 units, so no value within the limit is clipped) and SHALL NOT set a `maxLength` equal to the limit. Input SHALL never be silently cut, with one accepted exception: the browser cuts a paste longer than that 2x bound at the bound, and the result is still over the limit, so it shows the over-limit error and cannot be submitted. An over-limit error SHALL appear live, as soon as the trimmed code-point count exceeds the limit while the user is typing or pasting (not only on Submit), and SHALL clear when the value is back within the limit; an explicit field error from Submit or the server takes precedence while it is shown. A value over its limit SHALL show an inline error that states the limit, built from `TEAM_TOPIC_LIMITS` (Description: "Keep the description to 800 characters or fewer."; Name: "Enter a topic name of up to 100 characters."; Prompt: "Enter a prompt of up to 500 characters."), SHALL move focus per the submit rule, and SHALL NOT be submitted. These over-limit messages differ from the blank-field messages ("Enter a topic name.", "Enter a prompt."). Name, Prompt, and Vote type SHALL be marked required and Description marked optional. Each field SHALL show a character counter once its length reaches 80% of its limit. The counter SHALL read "<n> / <limit>" (for example "80 / 100" or "640 / 800"), SHALL count code points after trim, SHALL use normal (non-error) styling at exactly the limit and error styling only above it, SHALL NOT be a live region, and SHALL be referenced by the field's `aria-describedby` while it is shown. The form SHALL NOT require that the name and prompt differ (the use case's "distinct from the name" means a separate field). No copy in the form or its outcomes SHALL state or imply that the topic, its description, or a team definition will appear in a session. The form creates new topics only; it SHALL NOT edit an existing topic.

#### Scenario: No vote type is preselected
- **WHEN** a facilitator opens the add form
- **THEN** no vote-type option is selected
- **AND** the text "You can't change the vote type after the topic is created. Changing it later means removing this topic and adding a new one, which starts a new trend." is shown above the options

#### Scenario: The description is labelled as screen-only
- **WHEN** a facilitator opens the add form
- **THEN** the description field is labelled "Description (optional, shown on this screen only)"
- **AND** its helper text reads "Engineers won't see this during sessions. Use it as a note for whoever facilitates this team. A team definition is the place to explain what this topic means for this team."

#### Scenario: A counter appears at 80% of a limit
- **WHEN** a facilitator has typed 80 characters into Name
- **THEN** a character counter for Name reads "80 / 100"
- **AND** the counter is not a live region
- **AND WHEN** Name holds 79 characters
- **THEN** no counter is shown for Name

#### Scenario: The description counter shows the 800 limit
- **WHEN** a facilitator has typed 640 characters into Description
- **THEN** its counter reads "640 / 800"
- **AND WHEN** Description holds 639 characters
- **THEN** no counter is shown for Description

#### Scenario: Emoji are counted as one code point each
- **WHEN** a facilitator pastes 800 single-code-point emoji (1600 UTF-16 units) into Description
- **THEN** the counter reads "800 / 800" in normal styling, nothing is cut, and Submit is allowed
- **AND WHEN** 801 such emoji are present
- **THEN** "Keep the description to 800 characters or fewer." is shown, and Submit sends no request

#### Scenario: Trailing spaces do not count
- **WHEN** Description holds 800 characters followed by 5 spaces
- **THEN** the counter reads "800 / 800" and Submit is allowed

#### Scenario: Name and Prompt over-limit values are blocked
- **WHEN** a facilitator submits a Name of 101 code points
- **THEN** no request is sent and "Enter a topic name of up to 100 characters." is shown on Name
- **AND WHEN** a Prompt of 501 code points is submitted
- **THEN** no request is sent and "Enter a prompt of up to 500 characters." is shown on Prompt

#### Scenario: An over-limit error appears while typing
- **WHEN** a facilitator types the 801st code point into Description
- **THEN** "Keep the description to 800 characters or fewer." appears at once, without Submit, and the Description field is marked `aria-invalid`
- **AND WHEN** the value is shortened to 800
- **THEN** the error is removed

#### Scenario: Name typing stops at 200, not 100
- **WHEN** a facilitator types or pastes 150 characters into Name
- **THEN** all 150 are kept, the counter reads "150 / 100" in error styling, and Submit sends no request and shows "Enter a topic name of up to 100 characters."

#### Scenario: maxLength is twice the limit
- **WHEN** the add form is rendered
- **THEN** Name, Prompt and Description have `maxLength` 200, 1000 and 1600

#### Scenario: Identical name and prompt are allowed
- **WHEN** a facilitator submits a valid form whose name and prompt are the same text and no duplicate exists
- **THEN** the request is sent

### Requirement: Submitting validates required fields on the client before any request

On Submit, if the name or prompt is blank after trimming, or no vote type is selected, or a field exceeds its limit in code points after trim, the screen SHALL send no request, SHALL show an inline error on each failing field ("Enter a topic name.", "Enter a prompt.", "Choose a vote type.", or the field's over-limit message from the add form requirement), SHALL move focus to the first failing field in form order, and SHALL keep every entered value. The request SHALL carry the trimmed name and prompt (the server also stores them trimmed), and SHALL send `firstSessionDescription` as the trimmed description, or `null` when it is empty after trimming. If the server answers `422` with `error.field` equal to `name`, `prompt`, `voteType`, or `firstSessionDescription`, the screen SHALL show the screen's own message for that field and focus it: Name "Enter a topic name of up to 100 characters.", Prompt "Enter a prompt of up to 500 characters.", Vote type "Choose a vote type.", Description "Keep the description to 800 characters or fewer.". With no field or any other field it SHALL show exactly "The topic couldn't be added. Check each field and try again." at form level. The server's `422` `error.message` SHALL NOT be shown. Values SHALL be kept in every case.

#### Scenario: Blank required fields block submission
- **WHEN** a facilitator enters a name of only spaces, a prompt, and no vote type, and selects Submit
- **THEN** no request is sent
- **AND** "Enter a topic name." is shown on Name and "Choose a vote type." on Vote type
- **AND** focus is on Name and the prompt text is unchanged

#### Scenario: A whitespace-only description is sent as null
- **WHEN** a facilitator submits a valid form whose description contains only spaces
- **THEN** the request's `firstSessionDescription` is `null`

#### Scenario: An over-limit description blocks submission
- **WHEN** a facilitator submits a description of 801 code points
- **THEN** no request is sent, "Keep the description to 800 characters or fewer." is shown on Description, focus moves to it, and the text is unchanged

#### Scenario: A server field error lands on its field
- **WHEN** the server answers `422` with `error.field: "prompt"`
- **THEN** "Enter a prompt of up to 500 characters." is shown on the Prompt field and focus moves to Prompt
- **AND** the server's `error.message` is not shown
- **AND** every entered value is unchanged
