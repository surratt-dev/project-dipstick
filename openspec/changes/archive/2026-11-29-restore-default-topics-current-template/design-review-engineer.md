# Design review: Full Stack Engineer (Marcus Oyelaran)

Change: restore-default-topics-current-template (#310)
Reviewed: design.md, proposal.md, tasks.md, against packages/backend (topics.ts, content.ts, default-topic-maintenance.ts, session-topic-snapshot.ts), packages/shared (topic.ts), packages/frontend (TopicManagementPage.tsx, bulkRestoreCopy.ts, addCustomTopic.ts).

## Verdict

Implementable, boundaries are mostly clean, no new dependency or migration. The backend core (D1, D8, D9 to D12, helper shape) fits the existing code well. There are two real frontend/contract problems the design does not see (F1, F2), one task that contradicts the existing page flow (F3), and several smaller gaps. Fix F1 to F3 before implementation; the rest can be folded into tasks.

## Findings that need a design change

### F1. The bulk-restore preview on the client will diverge from the server (high)

`TopicManagementPage.tsx` (about line 1458) computes `bulkPlan = planDefaultRestore(data.archived.filter(isDefault)..., data.active names)` using the team's archived row names. The comment says it is "the same function the server runs, so it cannot drift". After this change the server feeds `planDefaultRestore` template names; the client only has team-copy names, and the screen deliberately never reads `defaultTopicsNotActive` (comment near line 1942, #197). Consequences:
- `canBulkRestore` and the dialog count (`previewed`) are computed on stale names. A team with an archived "Pawns" (template now "Delivery") and an active "Delivery" shows "restore 1", server skips it, and `bulkResultLine` prints "Restored 0 of 1 topics. The list changed after you opened this dialog." That is false and confusing, and it is exactly the stable-state case, not a race.
- The reverse also happens (client predicts a skip, server restores): the control may be hidden when restorable.

The design and tasks never mention the preview. Options: (a) expose the applied name per archived default row on `GET /topics/all` (a field on archived entries, e.g. the name restore would apply; this reopens the cut `currentDefaultName`, but now there IS a consumer); (b) have the preview call a server dry-run; (c) drop the "of N" claim and soften the copy. (a) is the cheapest and keeps one planner. Whichever is chosen, add a task and update the "cannot drift" comment. Also the single-restore confirm dialog text (`Restore "{topic.name}" for team?`) and `archivedRefetchFailedMessage(topic.name)` / `restoredRefetchFailedMessage(name)` use the stale name; the refetch-failed message should use the response name.

### F2. 409 message ownership contradicts the #299 convention (medium)

D6 specifies a server message template naming both topics. The existing client does not display server text for this case: it calls `parseTopicConflict` and renders client-owned `restoreNameActiveMessage(conflictingName)` (addCustomTopic.ts line 157; comment at TopicManagementPage ~line 960 says "the name-conflict text is client-owned (the server message is contract text)"). Task 5.3 says "show the 409 server message", which reverses that convention and the parity tests built on it. Also the 409 body only carries `conflictingTopicId` and `conflictingName`; the clicked name is not in it. Decide one of: keep client-owned text and add a variant that takes the clicked name (the client has it from the row), or add `restoringName`/`appliedName` to the error body. I recommend the first: no wire change, and only the client message needs the second arg. Update the spec/REST contract wording accordingly.

### F3. "Cleared on refetch" in task 5.2 defeats the signal (medium)

Single restore ends with `finishAfterTopicWrite`, a quiet refetch. Task 5.2 says the result line is in-memory and "cleared on refetch or navigation", which would clear it immediately after the restore itself. Bulk already has the right pattern (`bulkResult` state persists across the refetch, cleared on the next user action via `setBulkResult(null)` in `openBulkRestore`). Specify the same for the single-restore line: set after the refetch resolves, cleared on next restore, next write action, or navigation, not on the restore's own refetch. Per-row bulk lines need a keyed structure (topicId to line); the row they refer to is now in the active list under a possibly different name, so the line must name the applied name, not rely on row position.

## Backend implementability notes

### B1. Single-restore re-read must widen (low effort, easy to miss)
The #299 in-lock re-read selects only `id, name, status`. It now needs `prompt, first_session_description, is_default, template_topic_id`. The race-branch order (re-read inside lock, `TOPIC_ALREADY_ACTIVE` first, then the template read, then name rule) should be written into the design explicitly: the template SELECT goes after the "still archived" check so an already-active topic never triggers the read. The pre-lock `checkTopicExistsAndArchived` stays as the 404/422 fast path; custom topics (D12) must not issue the template query at all, which matters for mocked-DB test query ordering (B4).

### B2. Bulk archived read and UPDATE need new columns and array params
Bulk currently selects `id, name, display_order`. It needs `prompt, first_session_description, template_topic_id`. The UPDATE `FROM unnest($1::uuid[], $2::int[])` must become `unnest(uuid[], int[], text[], text[], text[])` for name, prompt, description (NULL elements are fine for text[]; make sure NULL description is preserved, not coerced to ""). Keep the `rows.length !== ids.length` guard. Unlinked and retired rows pass their own current values through the same statement, so there is one UPDATE shape for all classes. Note the all-or-nothing guarantee is also what protects against a partial wording overwrite.

### B3. `planDefaultRestore` needs no change
Task 1.1 says to extend it. It is pure and already carries whatever `name` it is given into `skipped`. Feeding applied names is purely a caller change. The existing bulk response code does `nameById.get(r.id) ?? r.name` from the archived rows; that line must switch to the applied name. Dropping task 1.1 avoids touching a shared function with a frontend consumer and the parity tests (#299 pairs). The planner is also where F1 bites, so keep its signature stable and change the data fed to it.

### B4. Mock-sequenced tests will shift
Route unit tests (topics tests, `topic-write-identifier-hygiene.test.ts`) mock `db.connect` and rely on query order. Inserting a template SELECT into linked-default restores will break them. Task 6.1 covers "tests that assert the original wording", but not query-order breakage. Add a note, and prefer the integration tests for the new behavior.

### B5. `updated_at`
The design says `updated_at` unchanged on 409 (correct). On success the content of the row changes, yet the current restore UPDATEs (single and bulk) do not set `updated_at`, while the #216 writer does. Decide explicitly: set `updated_at = now()` when any field changed (recommended; otherwise "last modified" lies) and say so in the spec. If someone reads `updated_at` for cache validation or audit tooling, this matters.

### B6. FOR SHARE reasoning is slightly off, outcome is fine
D8 says a plain read could tear. Under READ COMMITTED a single-statement SELECT is already one snapshot, so it cannot tear either; `FOR SHARE` only adds ordering (an in-flight template edit's row lock makes restore wait and then read the committed row; and restore blocks a later template UPDATE until it commits). That is acceptable and no lock cycle exists (I checked: the #216 writer takes `lockTeamTopics(SENTINEL)` then updates only sentinel rows; team creation reads template rows without locks). Two practical points: (1) FOR SHARE needs UPDATE privilege on `topics` (the app role has it, but note it); (2) restore has no `lock_timeout` while the writer sets one (default-topic-maintenance.ts line ~494). A stuck template writer makes restores hang until the HTTP layer gives up. Recommend `SET LOCAL lock_timeout` in the restore transaction (and a defined 5xx/retry path), or drop FOR SHARE for a plain SELECT, which is simpler and has no failure mode. I lean to plain SELECT unless there is a requirement that a template edit cannot interleave mid-restore; the design should state which property is actually wanted. Also state the transaction isolation assumed (READ COMMITTED).

### B7. `defaultTopicsNotActive` change is smaller than described
`default_topic_name` is already selected in the join. The change is `name: team_topic_id !== null ? default_topic_name : default_topic_name`, i.e. just use `default_topic_name`; the `team_topic_name` column can be dropped. Note this endpoint lists only ACTIVE-template entries and picks one linked row (lowest id) per default, so with duplicate archived linked rows only one id is offered. Consistent with D9, but the doc should say so.

Also: the retired-template case in D10 says such rows are "never in bulk-offered lists". That is true of `defaultTopicsNotActive` but bulk restore itself selects all archived `is_default` rows, so a retired-linked row IS restored by bulk (as `team_copy`). The wording in D10 should say this precisely.

### B8. Missing error paths
- Template row has a blank or whitespace-only name: D-section says "evaluated like any name" and a test is listed; confirm the name rule and `NOT NULL` accept it, and that restoring can produce an empty-name active topic. Decide whether blank template name should fall back to team copy (more sensible) rather than propagate an unrenderable topic.
- Template prompt or description longer than any team-side limit: no team-side CHECK exists, so fine, but state it.
- Failure of the template SELECT (timeout, connection): falls into the existing catch/rollback. Single restore's catch does not call `applyTimingFloor` (bulk does, D22); a thrown error path on the new query is a new timing-oracle surface for single restore. Either mirror bulk's floor in the single catch or state why not.
- Bulk with a single template row referenced by two archived rows where the winner is restored and the loser is skipped: covered (D9). Add that `changed_fields` map and response only list restored ids.
- Audit size: `changed_fields` is an id-keyed object over all restored rows while `skipped` is capped at 100; restored is uncapped today, so size is bounded by team topic count. Acceptable, say so.
- The #271 audit-inventory test pin: confirm the test shape (exact keys) so the new `changed_fields` key does not break the "filter by exact operation" reader inventory; task 6.7 mentions it, fine.

## Boundaries and coupling

- Clean: one shared helper used by single and bulk, writes only the real team, template read-only. Put the helper in `sessions/` (next to `default-topics.ts`), not in `routes/topics.ts`, so `content.ts` and tests can import it; keep SQL for the sentinel read via `canonicalDefaultsWhere` or an equivalent bound `DEFAULT_TOPICS_TEAM_ID` param (never interpolate), consistent with the #184 hygiene test that swaps the sentinel.
- Hidden coupling to watch: (1) the client planner (F1); (2) the #218 `BULK_RESTORE` copy and `bulkResultLine` assume actual vs previewed means a race; (3) the structural test for #216/#188 greps for writes; a new `SELECT ... FOR SHARE` on template rows should not trip it but run it early; (4) `RestoreTopicResponse` and `RestoreDefaultsResponse` live in shared types and are consumed by tests with strict shapes; additive fields are safe, but make them required in the type so the frontend does not need `?? []`.
- Assumption A1 guard (task 6.9): a grep-style structural test is cheap here and the repo already has the pattern; recommend doing it rather than the PR-body fallback.

## Smaller items

- Task 6.10 concurrency test: with FOR SHARE removed or not, make it an integration test (real Postgres), not mocked.
- D15 says "the page refetches"; combined with F3, specify order: set line after refetch.
- Task 1.3 ("confirm no sentinel lock") is a code-review check, not a task; fold into 6.8.
- Rate-limit and timing floor on single restore: extra query adds latency; floor is 150 ms (`CONTENT_TIMING_FLOOR_MS`), so no impact, but note the floor measures from handler entry.

## Summary of requested design edits

1. Add a mechanism for the client bulk preview and single-restore confirm text to use applied names (F1), or explicitly redesign the preview copy.
2. Resolve 409 message ownership and carry the clicked name (F2).
3. Fix task 5.2 clearing semantics (F3).
4. Drop task 1.1 (B3); widen reads and UPDATE shapes in tasks (B1, B2).
5. Decide `updated_at` (B5), FOR SHARE vs plain SELECT plus `lock_timeout` (B6), single-restore catch path timing floor (B8), blank template name behavior (B8).
6. Reword D10 and D13 accuracy points (B7); add test-ordering note (B4).
