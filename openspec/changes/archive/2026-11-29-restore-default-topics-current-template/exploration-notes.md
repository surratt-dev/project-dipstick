# Exploration notes: restore default topics at current template wording (#310)

Perspective: Devon Calloway (Internal Champion). Explore mode only; no code written. Revised after the Facilitator (Priya Nair) and BA (Marcus Delgado) reviews. Decisions are stated as decisions; section 9 lists the only questions that need a human.

## 1. Grounding: what the code does today (verified)

- Single restore (TOPIC-005, `packages/backend/src/routes/topics.ts` ~L1617-1790): flips the team's archived row to active, sets `display_order = MAX+1`, `restored_at/by`. Re-reads the row under the per-team advisory lock (`lockTeamTopics`), applies the #299 active-name rule against the row's OWN name, audits `topic.restored` with `{topic_id}` only. Never reads the template. Acts on any archived topic, default or custom. Response today: `{topicId, name, status, displayOrder, restoredAt}`.
- Bulk restore (`POST .../topics/restore-defaults`, ~L1822-1990): selects the team's archived `is_default = true` rows (linked or not), runs `planDefaultRestore` (shared, `packages/shared/src/types/topic.ts` ~L405; sorts by prior `displayOrder` then id, dedups by normalized name, skips `NAME_ACTIVE`), one UPDATE, audit `topic.defaults_restored`. Response `{restored:[{topicId,name,displayOrder}], skipped:[{topicId,name,reason}]}`.
- `defaultTopicsNotActive` (`content.ts` ~L975-1030): joins ACTIVE template rows (`canonicalDefaultsWhere`) to team rows by `template_topic_id` (#311). Entry name = the team row's own name when linked, else the template name. Entry `topicId` = the linked team row id, else the template id. Suppressed when another active team topic holds that name.
- Who can restore: `checkStandingFacilitatorOrAdminAuthorization` (a facilitator who is NOT a member of the team, or an application_admin). Team members cannot. Restore is also behind the customization lock: `getTopicLockState` locks a team until its first session completes. So restore never happens for a team that has not run a session, and never from inside a session.
- Facts that shrink the design question:
  1. **No team-side edit path (verified by grep).** Every `UPDATE topics` in non-test production code: archive (`topics.ts` ~L1524), restore (~L1726), bulk restore (~L1903), reorder (~L2125, ~L2138), annotation (~L2356, writes only `team_annotation` and its own provenance/clock), and `sessions/default-topic-maintenance.ts` (#216), which writes ONLY the template sentinel team's rows (name/prompt/description edit, archive, restore, reorder). A team cannot change its copy's name, prompt, vote type or description.
  2. On the template, `vote_type` is immutable (`DEFAULT_VOTE_TYPE_IMMUTABLE`). Only name, prompt and first-session description can differ between a team copy and the template.
  3. Past sessions are safe: `session_topics` snapshots `topic_name`/`topic_prompt` (and annotation) at session creation.
  4. `template_topic_id` has no unique index (deliberate in #311). Active and archived rows linked to one default can coexist.
- **#188 guard located and verified.** `checkWritableTeam` (`routes/topics.ts` ~L177-215) does one thing: `SELECT id FROM teams WHERE id = $1`, then compares `ctx.teamId === DEFAULT_TOPICS_TEAM_ID` and answers 404 TEAM_NOT_FOUND after a `topic.write_denied_template` audit. It runs on the REQUEST's team id only; it never reads template topic rows. TOPIC-005 and restore-defaults both call it (~L1654, ~L2057). The structural test (#216 `template-writer-structural.test.ts`, scanner in `routes/__tests__/helpers/template-writer-scanner.ts`) guards WRITES to the sentinel's topics. #310 adds a READ of template rows from a real team's restore and writes only the real team's rows, so neither guard is touched. The structural test must stay green unchanged; if it flags the new code, the new code is wrong, not the test.
- **Lock ordering verified.** The #216 maintenance writer takes `lockTeamTopics(SENTINEL)` and writes template rows only; per its header it never reads or writes a real team's topics. A real-team restore takes the team lock. No path takes both, so there is no lock cycle (see D8).

## 2. Devon's lens

The baseline must be trustworthy (FR-8.6: default set visible and easy to restore so teams can experiment without losing the baseline). A restore that hands back stale wording quietly forks the ritual's shared vocabulary across teams. Facilitator confirms the practical cost: she cannot compare trends across teams or hand a team to another facilitator without a "your question is different" conversation. Restore = the current canonical text.

Not wanted: any toggle or per-team "keep my wording" setting; any new modal, nudge or required acknowledgement; any change to no-manager, simultaneous-reveal, other-team-facilitator mechanics; any cross-team reach.

## 3. Requirement (decided)

User need (BA A2): as a facilitator restoring a default topic for a team I am not a member of, I get the question as the organization currently defines it. Traceability: FR-8.6.

> **FR-8.6a (restore at canonical wording).** When a team restores an archived default topic whose `template_topic_id` points at an ACTIVE template topic, the system SHALL set the team topic's name, prompt and first-session description to the template's values at the moment of restore (vote type is immutable on the template and already equal), SHALL preserve the team's annotation, annotation provenance and `template_topic_id`, SHALL NOT alter any past or in-progress session snapshot, and SHALL report which of name, prompt, first-session description changed (field names only). Where no active linked template topic exists (template row retired, or the team row is unlinked), the system SHALL restore the team's own copy unchanged and SHALL say so. Active-name uniqueness SHALL be evaluated on the name the topic will carry after restore.

Option choice (unchanged and now final): **(a) overwrite always.** (b) rejected: there is no edit signal to detect and no edit path to protect; it would be machinery for a nonexistent case and a configurable-in-spirit escape hatch. (c) rejected beyond the cheap half: storing the replaced team text would put topic text in team audit rows.

## 4. Decisions (response shapes and edge cases)

| # | Situation | Decision |
|---|---|---|
| D1 | Single vs bulk | Both overwrite. A facilitator restoring one archived default gets current wording, same as bulk (BA A3: yes). |
| D2 | Signal shape | One additive shape, same names on single and bulk. Per restored topic: `changedFields: Array<"name" \| "prompt" \| "firstSessionDescription">` (always present, empty when nothing changed; same vocabulary as #216's `changedFields`), `wordingSource: "current_default" \| "team_copy"` (present only when the topic is a default; absent for custom topics), `annotationKept: true` (present only when the topic has a team annotation AND `changedFields` contains `name` or `prompt`). No text values are added to responses beyond the `name` already returned. UI shows nothing when `changedFields` is empty and `wordingSource` is `current_default`. |
| D3 | Audit and log | `topic.restored` metadata becomes `{topic_id, changed_fields: [...]}`; `topic.defaults_restored` gains `changed_fields` per topic id. Field NAMES only, never text. The no-topic-text-in-audit rule stands. |
| D4 | Annotation | Kept unchanged. It is the team's own definition. Pushback on a persistent marker (see 7): the restore result carries `annotationKept` once, and that is all. |
| D5 | Renamed template row | Team row takes the NEW name. Recorded as an explicit business rule: restore is the one sanctioned exception to "team topic names do not change". Not a bug. |
| D6 | Name collision (single) | The rule runs on the template name. 409 `TOPIC_NAME_ACTIVE`, archived row left unchanged (name, prompt, status). Message names both what the facilitator clicked and what blocks it, e.g. `"Delivery" (restoring "Pawns") is already in use by an active topic. Archive that topic first, or leave this one archived.` Teams cannot rename, so archive is the only next step. |
| D7 | Name collision (bulk) | Skipped with reason `NAME_ACTIVE`, evaluated on the template name. The skipped entry carries the name applied (the template name); the existing "N restored, M skipped" line is the summary. No new summary mechanism. |
| D8 | Template read and locking | Read the linked template rows inside the team transaction, after `lockTeamTopics(team)`, with a single `SELECT ... FROM topics WHERE id = ANY(...) AND team_id = <sentinel> AND status = 'active' FOR SHARE`. No sentinel advisory lock is taken by restore, so no lock cycle with #216 (which never takes a team lock). A concurrent template edit either commits before the SELECT (restore sees the whole new row) or the SELECT waits on the row lock (restore then sees the whole new row). Never a torn read; one complete template version per row. Bulk reads all its template rows in one statement. |
| D9 | Duplicate linked rows | Bulk: winner = lowest prior `display_order`, then lowest id (as `planDefaultRestore` sorts today). `planDefaultRestore` is fed the restore-time (template) name for linked rows, so the loser collides and is skipped `NAME_ACTIVE`, left archived and unchanged. Single: the name rule decides, so a second linked row cannot restore while the first is active. No unique index (an index forbids legitimate archived+active coexistence; the post-overwrite name rule is the backstop). |
| D10 | Retired template row (archived) | Restore falls back to the team's own copy unchanged (`wordingSource: "team_copy"`, `changedFields: []`). It is not offered by `defaultTopicsNotActive` (unchanged, `canonicalDefaultsWhere` is active-only), so it never appears in bulk. Single restore from the archived list still works. The UI shows one quiet line on the result: "Restored your team's copy; this default is no longer in the current set." |
| D11 | Unlinked default (NULL link) | No fuzzy name matching. Single restore on the archived row's own id: restores as is, `wordingSource: "team_copy"`, same quiet line (wording: "Restored your team's copy; it is not linked to the current default set."). Bulk: restored as is under the existing plan (they are `is_default = true` archived rows today), each reported with `wordingSource: "team_copy"`. TOPIC-005 called with a TEMPLATE id (what `defaultTopicsNotActive` emits when the team has no linked row at all) keeps answering 404, since the single endpoint takes the team's own row id. Nothing about that call changes. |
| D12 | Custom (non-default) archived topic | Identical to today; the template is not read. Single restore branches on `is_default AND template_topic_id IS NOT NULL`. |
| D13 | List display | `defaultTopicsNotActive` entries show the TEMPLATE name (the name the topic will come back under) when linked, since the template is active by construction of the join. Suppression compares on that name. `topicId` unchanged. For archived entries in the same response, add one optional `currentDefaultName`, present only when the row is linked to an active template and that name differs from the row's own; the UI renders it inline as "Pawns (now Delivery)". Absent otherwise. |
| D14 | Display order | Single appends at MAX+1; bulk appends after the current max in prior-order sequence (prior `display_order` of the archived rows, then id). Unchanged. |
| D15 | Template edited between list read and click | Acceptable. The response reports the name actually applied and `changedFields`; the page refetches the list, so the new name and prompt are visible in the usual place. |
| D16 | Live and in-progress sessions | Restore writes only the team's `topics` row. Sessions use `session_topics` snapshots taken at creation, so a session in progress is untouched, including the topic being revealed. This is a stated requirement and a test, not an assumption (Facilitator 9, Q1). No special live-session gate is added. |
| D17 | Rollback | Accepted: a team that dislikes the new wording has no way back. The replaced text is only a superseded copy of template wording, and template history (DEFTOPIC-007 before/after) holds the template's own earlier values. Accepted by Devon as founding advisor. |

## 5. Facilitator moment of use

Restore happens during setup or maintenance (after the team's first session, by a facilitator from another team or an admin), never in the room. They are on the topic management page. What they see:

- Before: the defaults list shows the name the topic will come back under; an archived entry whose template name differs reads "Pawns (now Delivery)". No click is added, no confirmation is added (bulk already has its existing preview dialog; it shows the template names via the shared plan).
- After: the refreshed list shows the actual name and prompt in place. Beside the restored topic, one quiet line, only when it applies: "Restored with the current default wording." (`changedFields` non-empty), or the team-copy line (D10, D11). If `annotationKept`, the same line appends "The team annotation was kept; check it still fits." Nothing when nothing changed.
- Handoff: the line is the restore result, not stored state. A facilitator taking over reads the topic list as it now is, which is current by construction. They do not need to be told what changed, because there is no divergence left to explain.
- Admin template edits: teams learn of new template wording only when they restore (or are created). Deliberate; the #216 scope statement already says so ("Existing teams keep their current topics").

## 6. Unchanged by design

- Active-name uniqueness mechanism (409 `TOPIC_NAME_ACTIVE` single; `NAME_ACTIVE` skip bulk), now on the template name.
- #188 `checkWritableTeam` and the #216 structural writer test (verified in section 1).
- Customization lock, authorization (403 first), CSRF, rate limits, timing floor, cross-team isolation (every statement stays scoped by `team_id`).
- Snapshots of past and in-progress sessions.
- Assign-defaults / first-session copy (`copyCanonicalDefaults`) already copies current template wording, so a new team and a restored topic agree. Priya's first-session concern is covered; a team cannot even restore before its first session completes.

## 7. Reviewer feedback not taken (with rationale)

- **Persistent "wording changed + annotation exists" marker on the topic in later session setup (Facilitator 5).** Rejected. It needs new stored state (a flag or comparison column), a second surface, and invites a nudge to "resolve" it. The one-time `annotationKept` line on the restore result delivers the same warning at the only moment it is actionable.
- **Marking the trend line where wording changed (Facilitator 10, suggested addition 6).** Rejected for this change; recorded as a known limitation. It is trend re-modelling. Note that a restored topic was archived first, so its trend already has a gap at the restore, and `session_topics` snapshots keep every historical name and prompt, so a later change can derive "wording differed" with no loss. If wanted it is its own issue (section 9, Q3).
- **Diff view, changelog, "formerly X" hint before the click, confirmation (Facilitator 1, 3).** Rejected. Partly taken: the "Pawns (now Delivery)" inline text (D13) shows the new name before commit at no UI cost. The rest is heavier than a pre-session maintenance action deserves.
- **Showing new prompt in the response (Facilitator 2).** Not needed: the list refresh shows name and prompt where the facilitator already looks; the response stays text-free beyond the existing `name`.
- **Restore blocked or special-cased during a live session (Facilitator Q1, suggested 7).** Not added; snapshots already make it a no-effect case (D16), tested.
- **Success metric "100% textual identity" (BA E).** Taken as a test assertion (every restored linked-to-active row equals the template's name/prompt/description), not a runtime metric.
- BA suggestion for a requirement revisit trigger: taken as Assumption A1 below.

## 8. Assumptions, docs and tests

Assumptions (numbered, with trigger):
- A1. No team-side edit of name, prompt, vote type or description exists or is introduced. Trigger to revisit (b)/(c): any such capability is proposed. The design records this; the spec requirement says a team's default-topic copy is non-editable for those fields.
- A2. `template_topic_id` linkage is trustworthy (#311, migration 24); unlinked rows are never guessed at.
- A3. Wording copy for the three quiet lines is final only with Facilitator sign-off (Q2).

Docs to update:
- `requirements/design/REST API Contract.md`: DEFTOPIC "Accepted consequences" (~L1226) first sentence replaced (restore returns current wording; annotation kept; name may change; retired default restores team copy). TOPIC-005 and restore-defaults sections: response fields `changedFields`, `wordingSource`, `annotationKept`; 409/skip evaluated on the template name; `defaultTopicsNotActive` (~L705, L707) name shown and optional `currentDefaultName`; keep the unlinked-id 404 remark (D11).
- `requirements/BRD.md` FR-8.6 traceability (~L345, L347): "canonical wording on restore is still not met" becomes met; add FR-8.6a with the acceptance rows below; L329 follow-up list.
- Use case 08 "Restore Default Topics (bulk)": alternate flows for collision, retired template, unlinked, duplicate-linked.
- `docs/deployment.md` runbook mention of unlinked rows if behaviour text changes.

Acceptance (condensed from the BA's Given/When/Then, all adopted): wording refresh single and bulk; annotation, provenance, `template_topic_id` preserved; past and in-progress `session_topics` snapshots byte-identical after restore; signal present only on change, absent when nothing changed; audit/log carry field names only; rename collision 409 (single) and `NAME_ACTIVE` skip (bulk) with archived row unchanged; duplicate-linked winner by prior order then id; retired template and unlinked rows restore as-is and report `team_copy`; custom topic does not read the template; template edited mid-restore yields one complete version; locked team still refuses, template team still 404, no write touches the template, no cross-team effect, authorization/CSRF/rate limits unchanged; list shows template name and `currentDefaultName` when it differs.

Tests: update existing single/bulk restore tests that assert the original wording comes back. New: edit template then restore (name, prompt, description); renamed template with and without collision; archived template; unlinked row (single and bulk); duplicate linked rows; annotation preserved plus `annotationKept`; audit/log no text; bulk skip on template name; snapshot-untouched (completed and in-progress session); restored row textually equals the template for every linked-to-active row; #216 structural writer test and #188 tests unchanged and green.

## 9. Genuinely human-owned questions

1. Is any team-side topic edit (name, prompt, description) planned or on the backlog? I verified none exists in code; plans are not in the code. If yes, (a) is wrong and (b)/(c) reopen. Owner: product owner (Brian); needed before the proposal is accepted.
2. Sign-off on the three one-line copy strings (current-wording line, team-copy lines, the annotation-kept sentence). Owner: Facilitator (the #311 convention is that user-facing wording changes only with Facilitator sign-off).
3. Whether to open a follow-up issue for marking wording changes on the trend dashboard. Owner: product owner; not part of #310.
