## Review dispositions

Reviews: `propose-review-ba.md` (Marcus Delgado), `propose-review-exec.md` (Rachel Okonkwo). Reconciled by Devon.

Accepted from Exec (scope trimmed):
- `currentDefaultName` cut. No confirmed reader (the management screen does not read `defaultTopicsNotActive`). Linked entries still show the template name, with no new field.
- `annotationKept` and its line cut. The annotation is the team's own and stays untouched; no flag, no definition of "non-empty annotation" needed. Revisit only if the Facilitator asks for it after seeing real restores.
- Result strings collapsed from three (plus an annotation addendum) to two: "current wording" and "team copy" (retired, missing and unlinked share one line).
- Audit stays field names only (no flag-only downgrade): the names are what makes a restore explainable later, and it adds no text. Bulk uses one id-to-names object.
- Concurrency: one named test (alternating template versions, whole-version read). Not a gate on the first cut; no separate deadlock test (D8 argues there is no lock cycle).

Accepted from BA (precision): exact string equality for `changedFields` (NULL and empty description equal); display_order behaviour stated; missing template row treated as retired; blank template name evaluated like any name; already-active restore never overwrites; bulk atomicity stated; concrete no-opt-out variants; audit shape and example; 409 message template; superseded bulk response shape named and replaced, not duplicated; testable "quiet" (plain text, `role="status"`, transient, per-row in bulk); BRD note keeps FR-8.6 "partially met" and resolves the #311 "handled by #310" note; use case 08 alternate flows named.

Rejected or reshaped:
- BA: define "annotation exists" and add an empty-annotation scenario. Moot: `annotationKept` is cut.
- BA: separate retired and missing lines. One team-copy line is enough; the cause is not actionable by the team.
- BA: ask for the PO's A1 answer recorded in the proposal. I cannot confirm it. A1 stays a documented assumption, and the PR body must carry an explicit item for the product owner to confirm (who, when). A structural guard test (reusing the #216 scanner) is a required task (7.10).
- Exec: evidence of demand and blast radius. I have none to cite. This is a correctness and consistency fix ahead of demand, stated honestly; the PR body asks the product owner for blast radius (teams with archived defaults) before deciding on comms. It is behavioural-breaking only for a restored topic whose template was edited.
- Exec: effort. The trimmed plan drops the `defaultTopicsNotActive` field, the annotation flag, two of three strings and the gating concurrency tests; task count falls from about 55 to 36 and the API contract surface shrinks by two response fields.
- Copy strings: PROVISIONAL pending Facilitator sign-off, a merge gate (tasks section 10), not prose.
- Dashboard wording-change marker: not built. Task 8.2 puts a follow-up issue note in the PR body so it is not lost.

## Why

The baseline has to stay trustworthy (BRD FR-8.6: the default set is visible and easy to restore so teams can experiment without losing it). Today a restore hands back the team's own, possibly stale, copy of a default. When an administrator has since edited the template (#216), a restored topic quietly asks a different question from the one every other team is asked, and the ritual's shared vocabulary forks. Restore must mean "the question as the organization currently defines it" (issue #310; the "canonical wording on restore is still not met" row in BRD FR-8.6 traceability).

From Devon's seat the constraints are as important as the fix: no toggle, no per-team "keep my wording" setting, no new modal or required acknowledgement, no change to no-manager, simultaneous-reveal or other-team-facilitator mechanics, and no cross-team reach.

## What Changes

- Restoring an archived default topic (single, TOPIC-005, and bulk, `restore-defaults`) overwrites the team topic's name, prompt and first-session description with the linked ACTIVE template topic's values, as read in the restore transaction after the team lock. Overwrite always: no per-team opt-out.
- Preserved and untouched: annotation, annotation provenance, `template_topic_id`, and `display_order` behaviour. Past and in-progress `session_topics` snapshots are never touched. Already-active topics are never overwritten.
- Additive response signal, same names on single and bulk, per restored topic: `changedFields` (subset of `name`, `prompt`, `firstSessionDescription`, exact string equality, always present) and `wordingSource` (`current_default` or `team_copy`, defaults only). Field names only, never text.
- Audit: `topic.restored` metadata `{topic_id, changed_fields}`; `topic.defaults_restored` gains `changed_fields` as an id-to-names object. Field names only.
- Fallbacks: if the linked template row is retired, missing, or the team row is unlinked, restore the team's own copy unchanged and report `team_copy`. No fuzzy name matching.
- Active-name uniqueness is evaluated on the name the topic WILL carry (the template name). Single: `409 TOPIC_NAME_ACTIVE`, row unchanged, message template in the spec. Bulk: skipped `NAME_ACTIVE` with the template name. Duplicate linked rows: winner by restore order.
- A renamed template row renames the team row on restore: the sanctioned exception to "team topic names do not change".
- `defaultTopicsNotActive` shows the template name for linked entries. No new field.
- Template rows are read inside the team transaction with one plain `SELECT` (explicit columns, no lock) scoped to the `DEFAULT_TOPICS_TEAM_ID` constant and `status = 'active'`; a read error fails the restore closed, never to the team copy. A template row that is anomalous (blank or over-limit name, invalid prompt) restores as the team copy. Writes touch only the real team's rows. Bulk stays all-or-nothing.
- TOPIC-002 gains a required `appliedName` on archived entries so the screen's bulk preview, confirm dialog and 409 text use the same names as the server plan. The 409 text stays client-owned (#299).
- The #216 admin-facing `SCOPE_STATEMENT` and `RENAME_NOTICE` (and DEFTOPIC "Accepted consequences") are updated: admin edits now reach existing teams when they restore.
- Screen: two provisional one-line, `role="status"`, transient result lines, per restored topic, set after the restore's own refetch and cleared on the next action.
- Docs: REST API Contract (DEFTOPIC "Accepted consequences", TOPIC-005, restore-defaults, `defaultTopicsNotActive`), BRD FR-8.6 / new FR-8.6a, use case 08.
- **BREAKING (behavioral, not wire-breaking):** a restored default may come back under a different name and prompt than the team's archived copy. Responses only gain fields. The bulk response entry shape `{topicId, name, displayOrder}` is extended by the modified "The response reports actual outcomes" requirement, which replaces the earlier shape rather than sitting beside it.

## Capabilities

### New Capabilities
- `restore-at-current-default-wording`: FR-8.6a. Overwrite, preserved fields, signal shape, audit, fallbacks, rename collision rule, template read and locking, session-snapshot immunity, unchanged guards.

### Modified Capabilities
- `restore-topic`: the active-name rule runs on the name the topic will carry; 409 message template; audit `changed_fields`.
- `bulk-restore-default-topics`: skip rule on the template name; duplicate-linked and shared-name winner; response and audit signal; superseded entry shape.
- `default-topic-provisioning`: `defaultTopicsNotActive` linked entry shows the template name.
- `topic-management-screen`: two provisional result lines.

## Impact

- Backend: `packages/backend/src/routes/topics.ts` (TOPIC-005, restore-defaults, TOPIC-002 `appliedName`), `content.ts` (`defaultTopicsNotActive`), a new restore-wording helper in `sessions/`, `sessions/default-topic-maintenance.ts` (`SCOPE_STATEMENT`, `RENAME_NOTICE`), shared response types in `packages/shared/src/types/topic.ts` (`planDefaultRestore` itself unchanged), audit metadata builders.
- Frontend: topic management screen (bulk preview, confirm and refetch-failed text on `appliedName`, client-owned 409 variant, restore result lines).
- Tests: existing restore tests that assert archived wording comes back are updated (mocked-DB query order shifts); #216 constant pins updated; new tests in tasks including a required A1 structural guard reusing the #216 scanner. #216 `template-writer-structural.test.ts` and #188 tests stay unchanged and green.
- Docs: `requirements/design/REST API Contract.md`, `requirements/BRD.md`, use case 08; `docs/deployment.md` only if the unlinked-row runbook text changes.
- Threat model (`requirements/High-Level Architecture.md`): amend the #296 entry (restore takes its text only from the template and the customization lock applies to `application_admin` on restore, so #296 is not widened); add the read-only team-to-sentinel trust edge; record pull propagation of template integrity to existing teams on restore (mitigations: #216 validation and audit, field-names-only restore audit, no opt-out; residual: no rollback, and an audit loss if A1 breaks).
- No migration, no new column, no new index, no new dependency.

## Open assumption and PR-body items

A1: no team-side edit of a default topic's name, prompt, vote type or description exists (verified by grep of every production `UPDATE topics`) and none is planned. Overwrite-always is correct only while that holds. Trigger to revisit: any such capability is proposed. I cannot confirm "none is planned": the PR body must ask the product owner to confirm, with name and date, before acceptance.

PR-body items (not blockers for drafting, blockers for merge): product owner confirms A1; Facilitator signs off the two strings; product owner gives rough blast radius (teams with archived defaults) to decide on comms; note a follow-up issue to mark wording changes on the trend dashboard (not built here).
