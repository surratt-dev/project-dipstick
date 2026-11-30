# Implementation review: Solution Architect (Ingrid Sollenberger)

Change: restore-default-topics-current-template (#310). Reviewed against design.md D1-D23 on the working tree of branch agent-team/310-restore-default-topics-current-template.

## Verdict

Approve with one required fix (the D10 description-limit mismatch below, a small change) and three minor notes. Boundaries are respected and the shape matches the design.

## Design conformance

- Shared helper (design "Implementation shape"): `sessions/restore-wording.ts` is split as designed into a pure `classifyRestoreRows`, a single-statement `readTemplateRows` and the composing `resolveRestoreWording`. Single restore, bulk restore and the TOPIC-002 `appliedName` read all call it, so signal and collision behaviour cannot drift. Good.
- D8 / D8c: the template read is one plain SELECT, explicit columns, `$2` bound to the `DEFAULT_TOPICS_TEAM_ID` constant, `status = 'active'`, no `FOR SHARE`, no advisory lock. The module executes no write; both restore UPDATEs carry values as parameters and never reference the sentinel, so the #216 scanner stays green. `readTemplateRows` returns early with no query when nothing is linked (no read for custom or unlinked rows, D12/D11).
- D8a: single restore re-reads the target with the widened column list, checks `TOPIC_ALREADY_ACTIVE` before any template read, then resolves, then runs the name rule on the applied name, then UPDATEs. Order matches.
- D6: 409 carries the contract message only when applied name differs from the clicked name (`restoreRenamedNameActiveMessage` lives in `@dipstick/shared`, so client and server share one template, which is the parity the design wanted); body fields unchanged, no audit row, no timing regression (floor applied before send).
- D10a: errors propagate; single-restore catch now applies `applyTimingFloor` and guards the ROLLBACK so a rollback failure cannot mask the original error. Fail closed, never `team_copy` on error.
- D3 / D20: `topic.restored` metadata is `{topic_id, changed_fields}`; bulk audit adds an id-keyed `changed_fields` omitting empty entries; field names only. `updated_at` advances only on change in both paths (bulk compares with `IS DISTINCT FROM` and treats NULL and empty description as equal, consistent with D2).
- D9: bulk feeds `planDefaultRestore` the applied names; planner and signature untouched (B3). The `rows.length !== ids.length` guard is kept.
- D21: `SCOPE_STATEMENT` and `RENAME_NOTICE` updated with the prefixes the pinned tests require; marked provisional pending sign-off (merge gate, not an implementation defect).
- Layering: `sessions/` does not import from `routes/`. The add-custom validator limits were extracted to `sessions/topic-field-validation.ts` and `routes/topics.ts` now imports them, keeping messages byte-identical. This is the right direction of dependency and follows the existing `default-topic-validation.ts` / `default-topic-maintenance.ts` split pattern.
- New structural test (`topic-wording-writers-structural.test.ts`) implements the required A1 guard (6.9) by reuse; correct approach.

## Patterns consistent with existing code

Yes: pg-style `Queryable` interface in the same style as other session helpers, `request.log.warn` with ids and a reason code only, `applyTimingFloor` on every exit, error envelope helper reuse, shared constants in `@dipstick/shared`. No new abstractions beyond the one helper.

## Flagged gap: template description limit 800 vs team-side 500 (D10)

Confirmed in code. `default-topic-validation.ts` (admin maintenance, #216) allows name 60, prompt 400, description 800 (code points). `topic-field-validation.ts` (team Add) allows name 100, prompt 500, description 500 (UTF-16 units). Name and prompt admin limits are strictly inside the team limits, so they can never trip the classifier. Only the description can: a valid 501-800 character template description is classed `anomalous`, restores as `team_copy`, and logs a warning for a perfectly valid row. That silently defeats the change's purpose for exactly the rows with the longest text, and it floods the operator log with false anomalies (one per bulk restore per team).

Which limit is the right one: restore copies TEMPLATE text, so the template-side limit is the authority for a template row. The team-side limit exists to stop team input; there is no team edit path (design fact 1). Precedent already exists: `copyCanonicalDefaults` puts up to 800-char descriptions into new teams' rows, so a 501-800 character description on a team row is already a legal state. Restoring one creates nothing new.

Recommendation: keep D10's anomaly guard (its purpose, blank or corrupt template rows, is sound) but validate template rows against the template-side description ceiling. Do NOT swap in `validateTextField` / `findDefaultRowViolation` wholesale:
- they throw on a null description (a NULL template description is valid and common);
- the plain-text rule (HTML-like, URLs, control chars) is stricter than "usable" and would reclassify legacy seed rows that the team side happily holds, which would be a new false-anomaly source;
- they trim and count code points, whereas the classifier compares untrimmed values.

Small fix, estimated under an hour including tests:
1. In `topic-field-validation.ts` add `isValidTemplateDescription(raw)`: null/undefined valid; otherwise a string with `codePointLength(raw) <= DESCRIPTION_MAX` (import `DESCRIPTION_MAX` and `codePointLength` from `default-topic-validation.ts`, same directory, no cycle: that file does not import the classifier). Leave `isValidTopicDescription` (500) for Add.
2. Give `firstInvalidTopicField` a template mode or add `firstInvalidTemplateField` that uses it; call that from `classifyRestoreRows`. Name and prompt keep the existing checks.
3. Tests: restore-wording unit tests for descriptions of 500, 501, 800 (current_default, field changed) and 801 (anomalous); one integration case for a 600-character description restoring at current wording for single and bulk; confirm TOPIC-002 `appliedName` follows (it uses the same helper, so it should with no further change).
4. Update D10 wording ("description violates the template-side limit, 800") and the spec scenario that currently says team-side limits; note the reason (template is the source of record) so the implicit decision becomes explicit.

Non-goal for this fix: do not raise the team Add limit (500) or add a team edit path; that is a product question and independent.

Open follow-up (not blocking): the frontend never validates restored text, so a 800-char description simply renders; confirm the first-session description display has no 500-char assumption (a quick look at the component, no change expected).

## Minor notes

1. `topics.ts` bulk path uses `as NonNullable<ReturnType<typeof wordingById.get>>` casts. Safe because `resolveRestoreWording` returns one entry per input row, but a small `getOrThrow` helper would remove the casts and give a clear error if the invariant ever breaks.
2. The comment on the TOPIC-002 `appliedName` call and the "cannot drift" comment should be re-read once after the description fix, since they refer to the classifier limits.
3. D8 constraint (b): `readTemplateRows` selects an explicit column list, good. A one-line comment already says never `SELECT *`; the structural test covers the sentinel scoping, which is the part that matters.

## Boundaries and operability summary

- System boundary: restore reads the sentinel read-only with constant scope; writes touch only the real team's row. No new external interface; the REST contract adds `changedFields`, `wordingSource` (single/bulk) and `appliedName` (TOPIC-002 archived entries), all additive and documented in the contract doc.
- Operability: anomalies log a topic id and reason code only; failures fail closed with the existing 5xx path; no new locks, so no new deadlock or hang mode.
- Decision visibility: D1, D5, D17 and the A1 assumption are all documented and guarded by test 6.9. The one implicit decision found in the code (team-side description limit applied to template text) is the gap above, and it should be made explicit as recommended.
