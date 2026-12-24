# Proposal Review: Business Analyst (Marcus Delgado)

Change: `restore-default-topics-current-template` (issue #310, FR-8.6 / new FR-8.6a)
Reviewed: `proposal.md`, all five `specs/*/spec.md`. Checked against `requirements/BRD.md` FR-8.6 traceability notes (#218, #216, #299, #311).

## Verdict

Approve with conditions. This is one of the stronger proposals I have reviewed. The core behaviour (overwrite name/prompt/description from the active linked template, keep annotation and link, fall back to the team copy when retired or unlinked) has explicit GIVEN/WHEN/THEN scenarios, and the constraints Devon cares about (no toggle, no modal, snapshots untouched) are testable. The gaps are in edge-case definitions, a few pieces of vague wording, and one blocking open item. None needs a redesign.

Fit with the BRD: the proposal closes the "canonical wording on restore is still not met" row. It correctly declines to mark FR-8.6 fully met, since visibility for teams whose default rows were deleted or never existed stays open. Say so in the traceability note you add, so FR-8.6 is not silently upgraded.

## Blocking before acceptance

1. **A1 is unconfirmed.** The whole "overwrite always" decision depends on "no team-side edit of default topics exists", and the proposal says it needs product owner confirmation. Record the PO's answer in the proposal (who, when), the same way #299 recorded its confirmation on 2026-10-18. Until then the spec's "SHALL be revisited" language is a hope, not a control. Suggested control: a test or grep-based structural check, like the #216 writer test, that fails when a production `UPDATE topics` touching name, prompt or description appears outside restore. If that is too heavy, say explicitly that A1 is not guarded.
2. **Result-line copy is pending Facilitator sign-off.** The scenarios quote the strings verbatim, so an implementer will build them. Mark them "provisional" in the scenarios, or get sign-off first. The spec sentence "final only with Facilitator sign-off" should become a task gate, not prose.

## Capability-by-capability findings

### restore-at-current-default-wording (new)

Specific enough: overwrite, preserved fields, fallback matrix, template-read locking, snapshot immunity.

Implicit or vague, with suggested conditions:

- **"Differed before the restore" (changedFields).** Define the comparison. Suggested: exact string equality on the stored values, no trim or case folding. A name change from "Pawns" to "pawns " therefore counts as changed. Add a scenario for case-only change. Also define NULL versus empty string for `firstSessionDescription`: suggested, treat both as "no description" and not as a change.
- **"Annotation exists".** Define: non-NULL and non-empty after trim? Or any non-NULL? Add a scenario with an empty-string annotation. Expected: `annotationKept` absent.
- **Display order after restore.** The duplicate-winner rule uses "prior `display_order`", but the spec never says whether restore changes `display_order`. Add: restored topic keeps its prior `display_order` (or is moved to the end, whichever exists today) and `status`/`archived_at` transitions are unchanged. Otherwise two implementers will differ.
- **Template row missing (not archived).** Fallback covers "archived" and "NULL link". A link pointing at a deleted or non-existent row is a third state. Suggested condition: treated as retired, `team_copy`, line "no longer in the current set". Add a scenario. Related: a template row that is active but belongs to a non-sentinel team (data corruption) should be treated as not found, which the `FOR SHARE` sentinel scope already implies. Say so.
- **Template values that are themselves blank.** If the active template name is blank or whitespace (legacy), what happens? The bulk spec has a blank-name scenario for team rows; mirror it for template names.
- **Two different linked templates renamed to the same name.** Bulk's sequential seen-set should handle it, but there is no scenario. Add one: both restored in order, second skipped `NAME_ACTIVE` with the template name.
- **Already-active restore.** What does restore do to a row that is already active (double click, stale UI)? Presumably existing behaviour, so state "unchanged from restore-topic" and confirm that no overwrite occurs on an already-active row. This matters now because a stale double submit could otherwise overwrite wording on an active topic.
- **Bulk atomicity.** Is bulk restore all-or-nothing in one transaction, or per-row? One failing row (e.g. template read error) must not leave a partial state without a stated rule. Add a condition.
- **"One complete template version, never a mix".** Good intent, hard to test. Suggested test condition: a concurrent update harness where the template row alternates between two known versions, and the restored row must equal exactly one of them. Put that in the tasks as the acceptance test.
- **"No opt-out" scenario** says "any extra body field, header or role". Test-wise this is unbounded. Make it concrete: body field `keepWording: true`, header `X-Keep-Wording: 1`, and `application_admin` role, each producing a response identical to the baseline.

### Response signal (`changedFields`, `wordingSource`, `annotationKept`)

- Good, closed vocabulary. Missing: the exact JSON shape for bulk (is it on each `restored[]` item?) and for `skipped[]` (no signal fields, presumably). State it.
- `wordingSource` "absent for a custom topic" and "defaults only": define "default" as `is_default = true` (the bulk spec already says `is_default` is the only marker). Say it here too.
- Audit `changed_fields` "per topic id" for bulk: the data shape is not given (map of id to array? array of objects?). Specify one, with an example, since the audit inventory structural test (#271) will be pinned to it.
- `topic.restored` for a fallback or custom restore: is `changed_fields` present as `[]` or absent? Say "always present".

### restore-topic (modified)

- The 409 message is "to name both the topic clicked and the blocking name". Give the template string with placeholders, for example: `"<clicked name> would come back as '<template name>', which is already an active topic."` Otherwise it is untestable beyond a substring check. Also decide whether the blocking name shown is the template name or the existing active topic's stored name (they may differ in case or whitespace). Suggested: the template name.
- Confirm the unchanged-row scenario also covers `updated_at` and that no audit row is written on a 409.

### bulk-restore-default-topics (modified)

- The old "byte-for-byte unchanged response" requirement is superseded. Make sure the modified delta REMOVES or rewrites that sentence rather than adding a contradicting one, or the spec will carry two rules.
- "Winner among same-named archived defaults ignores history" is existing; confirm the new duplicate-linked rule (lowest `display_order`, then id) does not conflict with "earlier in restore order". State which governs when they disagree. Suggested: restore order is by `display_order, id`, so they coincide; say that explicitly.
- Skipped entry "carries the name applied". Specify the field (`name`?) and confirm it is the template name, not the archived name, because the Facilitator will read it.

### default-topic-provisioning (modified)

- `currentDefaultName` is "optional ... on archived entries whose row name differs". Define "differs" (exact equality, as for `changedFields`) and which entries lack it (active, unlinked, retired-template). Add a scenario for each omission case.
- Entry `name` becomes the template name for linked entries. State what unlinked and retired entries show (the team row name, I assume).

### topic-management-screen (modified)

- **Bulk placement is ambiguous.** "Beside the restored topic" works for single restore. For a bulk restore of, say, 8 topics, does each restored row get its own line, or is there one summary? Suggested condition: per-row line next to each restored topic, no line for rows with nothing to say, and no aggregate banner. Add a bulk scenario.
- "Quiet" is a design adjective, not a condition. Replace with testable: plain text, no icon, no colour change beyond the existing secondary text style, not announced as an alert (use `role="status"` or equivalent), dismisses with the next list refresh or navigation, never persisted.
- Lifetime of the line: how long it shows, and whether it survives refetch. "Never stored" implies it vanishes on reload. State that.
- Accessibility: announce politely to screen readers, not assertively.
- The "Participants see nothing" scenario needs a concrete check, for example: session view payloads contain no `changedFields`, `wordingSource` or `annotationKept`, and a restore during an open session does not alter what an in-progress session shows.

## Vague language to tighten

| Phrase | Where | Replace with |
|---|---|---|
| "quiet line" | proposal, screen spec | text-only, status role, transient (see above) |
| "possibly stale" | proposal Why | fine as rationale, not a requirement |
| "at the moment of restore" | proposal | "as read in the restore transaction after the team lock" (spec already says this, align the proposal) |
| "easy to restore" | Why | not testable, keep as rationale only |
| "one complete template version" | locking req. | name the concurrency test (above) |
| "check it still fits" | annotation line | pending sign-off, see blocking item 2 |

## Traceability and docs

- Tasks list updating BRD FR-8.6, new FR-8.6a, REST contract and use case 08. Add: the BRD traceability note must state that FR-8.6 stays "partially met", and that the #311 note's "handled by #310" for unlinked defaults is now resolved (they restore as team copy). Without that, the BRD keeps a dangling promise.
- Use case 08 needs a new alternate flow for each fallback (retired, unlinked, rename collision) and a postcondition change ("topic carries current default wording"). Name those flows in the tasks.
- The proposal mentions a possible follow-up issue for trend dashboard markers. Open it, or say explicitly that it is dropped, so it is not lost. This is a real Facilitator concern: a renamed topic on the trend dashboard silently splits or merges history.

## Concrete acceptance conditions (summary checklist)

1. Restoring a linked default with an edited active template yields name, prompt, description equal to template; annotation, provenance and link unchanged (single and bulk).
2. `changedFields` lists exactly the differing fields by exact equality; `[]` when none; present on every restored item.
3. `annotationKept: true` only when annotation is non-empty and `name` or `prompt` changed.
4. Retired, missing and unlinked templates give team copy, `team_copy`, `changedFields: []`, no name matching, the correct line.
5. Collision on the template name: single gives 409 with a message naming both names and the row unchanged with no audit row; bulk skips with `NAME_ACTIVE` and the template name.
6. Duplicate linked rows: exactly one restored, deterministic by `display_order` then id.
7. No request variation changes the outcome (named variants).
8. Session snapshots byte-identical, including an in-progress session.
9. Audit rows contain only ids and field names; a test scans the row for the seeded name, prompt and description text.
10. #188 and #216 tests unchanged and green; locked team, template team id and team member keep 409, 404, 403.
11. Screen shows exactly the stated line for each response combination and nothing otherwise; no modal, no persisted marker.
12. Restoring an already-active topic does not overwrite wording.
13. A1 confirmed by the PO and recorded.

## Questions for the product owner / Facilitator

- A1 confirmation (blocking).
- Final line wording (blocking for the UI task).
- Should a restore that changes the topic NAME warn about trend-history continuity? Currently no, which is consistent with "no new modal", but the dashboard follow-up should be filed.
