## ADDED Requirements

### Requirement: A restore shows a short wording line per restored topic, only when it applies

After a successful single or bulk restore the screen SHALL show, next to each restored topic and only when it applies, one line taken from the response: when `changedFields` is non-empty, "Restored with the current default wording."; when `wordingSource` is `team_copy`, "Restored your team's copy; it is not part of the current default set." (one string for retired, missing and unlinked). Nothing SHALL be shown when `changedFields` is empty and `wordingSource` is `current_default` or absent. The line is plain text with no icon and no colour change beyond the existing secondary text style, is rendered in an element with `role="status"` (polite, never an alert), is held in client memory only, is set after the restore's own list refetch resolves (so that refetch does not clear it), and disappears on the next restore, the next write action or navigation; it is never persisted. A bulk line is keyed by topic id and names the applied name from the response. A bulk restore shows a line per applicable row and no aggregate banner. The screen SHALL add no confirmation, modal, persistent marker or required acknowledgement, and the refetched list SHALL show the actual name and prompt. A `409 TOPIC_NAME_ACTIVE` for a renamed default SHALL show the client-owned name-conflict text (the existing #299 convention; the server message is contract text) in a variant naming the applied name and the clicked name, using `appliedName` and the row's name; the 409 body gains no field. The bulk preview, `canBulkRestore`, the dialog count, the single-restore confirm dialog and the refetch-failed messages SHALL use each archived default's `appliedName`, so they agree with the server plan. The two strings are PROVISIONAL: they are final only with Facilitator sign-off, which is a merge gate in tasks (section 10).

#### Scenario: Wording refreshed
- **WHEN** a restore returns `changedFields: ["prompt"]`
- **THEN** a `role="status"` element beside that topic reads "Restored with the current default wording." and nothing else is added

#### Scenario: Nothing changed
- **WHEN** a restore returns `changedFields: []` and `wordingSource: "current_default"`
- **THEN** no wording line is shown

#### Scenario: Team copy fallback
- **WHEN** a restore returns `wordingSource: "team_copy"`
- **THEN** the team-copy line is shown beside that topic

#### Scenario: Bulk restore
- **WHEN** a bulk restore returns three restored entries, one with changed fields, one `team_copy`, one unchanged
- **THEN** two lines appear, each beside its own topic, with no aggregate banner, and they are gone on the next restore, write action or navigation (not on the restore's own refetch)

#### Scenario: Participants see nothing
- **WHEN** a session is open for the team and a restore occurs
- **THEN** no session view payload contains `changedFields` or `wordingSource`, and what the open session shows is unchanged

#### Scenario: Preview agrees with the server on a renamed default
- **GIVEN** an archived "Pawns" whose template is now "Delivery" and an active "Delivery"
- **WHEN** the bulk restore dialog opens
- **THEN** that row is previewed as skipped (not restored) and no false "list changed" line follows the restore
