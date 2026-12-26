## ADDED Requirements

### Requirement: The draft page recovers from a zero-topic state on return without a reload

While the draft control view shows an explicit `activeTopicCount` of 0, the frontend SHALL run one facilitator-state refetch when the document becomes visible or the window regains focus. It SHALL skip the refetch while another is in flight, and when the previous refetch started less than 1000 ms earlier, so `visibilitychange` and `focus` fired together make exactly one request. It SHALL NOT poll on a timer, SHALL NOT refetch when the count is not 0, and SHALL NOT provide a manual "Check again" control. The refetch SHALL be silent: it SHALL NOT change any rendered element or announce anything unless the refetched count is 1 or more. A refetch that fails from a network error or a 5xx response, returns 0, or returns no count SHALL leave the zero-topic block as it was. For a draft result with no `activeTopicCount`, the frontend SHALL keep its current state unchanged (the return refetch holds on an absent count and never writes it over the stored zero). A 403 or 404 response SHALL NOT be silent: it SHALL show the existing load-error view. An expired draft SHALL take the existing reauth path with no additional message. A refetch result showing the session is no longer in draft SHALL swap in the live view as today (the one visible exception). Listeners SHALL be attached only in the zero state and removed on unmount, recovery, leaving draft and reauth. When the count is 1 or more, the zero-topic copy and controls SHALL disappear, "Open the room" SHALL enable, a persistent `aria-live="polite"` element present in draft state SHALL change to "Ready to open the room", and if keyboard focus was inside the removed block it SHALL move to "Open the room". The refetch SHALL NOT enable "Open the room" while the count is 0, SHALL NOT create or alter a session, and SHALL NOT change the 409 `NO_ACTIVE_TOPICS` behaviour of Open the room. The "Ready to open the room" text SHALL appear only after a 0-to-1+ recovery, never on initial load with a count of 1 or more.

#### Scenario: Return to the tab after an admin assigns defaults
- **GIVEN** a draft page in the zero-topic state and an administrator then assigns the team's default topics
- **WHEN** the facilitator returns to the tab
- **THEN** one refetch runs, the zero-topic block disappears, "Open the room" is enabled, and the live region reads "Ready to open the room", with no reload

#### Scenario: Both events fire together
- **WHEN** `visibilitychange` and `focus` fire synchronously
- **THEN** exactly one facilitator-state request is made

#### Scenario: Return event while a refetch is in flight or within 1000 ms
- **WHEN** a return event fires while a refetch is in flight, or less than 1000 ms after the previous refetch started
- **THEN** no second request is made

#### Scenario: Still zero is silent
- **WHEN** the refetch reports 0, reports no count, or fails from a network error or 5xx
- **THEN** no element changes, nothing is announced, and the zero-topic block remains

#### Scenario: Access lost is not silent
- **WHEN** the return refetch returns 403 or 404
- **THEN** the existing load-error view is shown with the server message

#### Scenario: Opened elsewhere
- **WHEN** the return refetch shows the session is no longer in draft
- **THEN** the live readiness view is shown as today

#### Scenario: Listener teardown
- **WHEN** the page unmounts, recovers, or enters reauth, and a return event then fires
- **THEN** no facilitator-state request is made

#### Scenario: No announcement on initial load
- **WHEN** the page loads with a count of 1 or more
- **THEN** the "Ready to open the room" text is not present

#### Scenario: Expired draft
- **WHEN** the refetch returns expired
- **THEN** the existing reauth flow runs and no extra message is shown

#### Scenario: No timer and no request when topics exist
- **WHEN** the page sits in the zero-topic state with no visibility or focus event, or the count is 1 or more and a return event fires
- **THEN** no facilitator-state request is made

#### Scenario: Focus moves on recovery
- **GIVEN** keyboard focus is on "Copy message for an administrator"
- **WHEN** the refetch recovers the count
- **THEN** focus moves to "Open the room"

#### Scenario: Topics archived again before the click
- **WHEN** the count had recovered, topics are archived, and "Open the room" is activated and refused with 409 `NO_ACTIVE_TOPICS`, and the refetch returns 0
- **THEN** the zero-topic block (copy, message and Copy control) is shown again, "Open the room" is disabled, no inline error is shown, and the "Ready to open the room" text is blank

#### Scenario: 409 whose refetch fails
- **WHEN** the 409 refetch fails
- **THEN** the existing inline server message is shown, as today

### Requirement: The draft page lets the facilitator hand the admin a link

In the zero-topic state the draft page SHALL show the text `This team has no active topics, so a session can't open. Please assign the default topics: <origin>/team/<teamId>/topics` as plain selectable text, and one control, "Copy message for an administrator", that copies exactly that string to the clipboard, where `<teamId>` comes from the route, `<origin>` is `window.location.origin`, and the apostrophe is ASCII `'`. It SHALL work after a reload. The control and message SHALL be rendered only when the route `teamId` matches a UUID shape (no encoding is applied). The message SHALL contain no session, draft, score, participant, facilitator or team-name data. A persistent `role="status"` element SHALL read "Message copied" after a successful write, or "Couldn't copy. Select the message above." if the write rejects or the clipboard API is unavailable; it SHALL be mounted empty in the zero-topic block, replaced on each click, and stay until the next click, the existing 8 s auto-clear of `useCopyToClipboard`, or unmount, using its own hook instance separate from the join-link banner. The visible text and the copied string SHALL come from one function. Nothing SHALL be copied automatically. The page heading, on both the draft and live readiness views, SHALL be the router-state team name after removing control and bidi characters, trimming and truncating to 100 characters, when non-empty, otherwise "This team", rendered as literal text, and SHALL never show a raw team id. No backend or API response SHALL change, and 409 `NO_ACTIVE_TOPICS` bodies SHALL continue to carry no team identifier.

#### Scenario: Exact clipboard text
- **WHEN** the facilitator activates the control on team id T
- **THEN** the clipboard string equals `This team has no active topics, so a session can't open. Please assign the default topics: <origin>/team/T/topics`

#### Scenario: Works after reload
- **WHEN** the page is reloaded (no router state) and the control is activated
- **THEN** the same message is copied and the heading is "This team"

#### Scenario: Empty or whitespace team name hint
- **WHEN** the router-state team name is empty or whitespace
- **THEN** the heading is "This team"

#### Scenario: Invalid team id
- **WHEN** the route `teamId` is not UUID-shaped (for example `abc/../x`)
- **THEN** the message and the Copy control are not rendered and nothing is copied

#### Scenario: Hostile or long name hint
- **WHEN** the router-state team name contains `<script>` or `<img onerror>` markup, bidi or control characters, or exceeds 100 characters
- **THEN** it is shown as literal text with control and bidi characters removed and truncated to 100 characters, and the live readiness view shows the same label

#### Scenario: Clipboard rejected
- **WHEN** the clipboard write rejects
- **THEN** the message text is still visible and selectable, the status reads "Couldn't copy. Select the message above.", and "Message copied" is not shown

#### Scenario: 409 bodies unchanged
- **WHEN** Open the room is refused with `NO_ACTIVE_TOPICS`
- **THEN** the response message carries no team id or name

### Requirement: Zero-topic draft page copy is admin-first, reassuring and jargon-free

For an explicit `activeTopicCount` of 0 the draft page SHALL show exactly: "This team has no active topics yet, so the room can't open. Your session is saved. Ask an application administrator to assign the team's default topics. The Copy message for an administrator button gives you a message to send." (ASCII apostrophes, no ellipsis). The copy SHALL be identical for locked and unlocked teams and the component SHALL take no lock-state input. The rendered text SHALL contain none of `NO_ACTIVE_TOPICS`, `snapshot`, `assign-defaults`, `409`, `topic lock`, `first_session`. This supersedes the zero-topic sentence in "Draft-status landing after session creation"; the existing "Go to Topic Management" link element is unchanged, the facilitator gains no new ability, and "Open the room" stays disabled.

#### Scenario: Copy shown on an explicit zero
- **WHEN** `activeTopicCount` is 0
- **THEN** the copy above, the message text, "Copy message for an administrator" are shown, there is no "Check again" control, and "Open the room" is disabled

#### Scenario: Forbidden terms
- **WHEN** the zero-topic block is rendered
- **THEN** its text contains none of the forbidden terms

#### Scenario: Absent count is not zero
- **WHEN** `activeTopicCount` is absent
- **THEN** the zero-topic copy is not shown and Open the room is not disabled for that reason
