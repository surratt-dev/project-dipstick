# Implementation Review: Security (Tomás Ferreira)

Change: restore-default-topics-current-template (#310)
Reviewed against: design.md (D8, D8c, D10a, D18, D21, D23), design-review-security.md (S1-S6).
Reviewed: `sessions/restore-wording.ts`, `sessions/topic-field-validation.ts`, diffs of `routes/topics.ts`, `routes/content.ts`, `sessions/default-topic-maintenance.ts`, shared types, `topic-wording-writers-structural.test.ts`, `restore-current-wording-integration.test.ts`, `restore-wording.test.ts`, High-Level Architecture 8.1.1 (d), (h), (j). No code was modified. I did not execute the test suite.

## Verdict

Approve. No blocking findings. Every condition from the design review is implemented as designed. Two Low findings (one missing route-level test, one guard-evasion note) and a few observations. None needs to hold the merge.

## Checklist

| Check | Result |
|---|---|
| Sentinel read uses `DEFAULT_TOPICS_TEAM_ID` constant, explicit columns, never annotation | Pass |
| Fail closed on template read error | Pass in code; test coverage partial (F1) |
| No topic text in audit rows, logs, structured events | Pass |
| Restore UPDATE separate from sentinel SELECT (#216 scanner) | Pass |
| Timing floor / 404 indistinguishability | Pass |
| Customization lock and role checks unchanged | Pass |
| A1 structural guard | Pass, with a note (F2) |
| Threat model amendments | Pass |

## Detail

### Sentinel read (S1): pass
`readTemplateRows` is the only sentinel reference. SQL is `SELECT id, name, prompt, first_session_description FROM topics WHERE id = ANY($1) AND team_id = $2 AND status = 'active'` with `$2` bound to the imported `DEFAULT_TOPICS_TEAM_ID`. The linked ids come from the team's own rows, but the `team_id` filter means a link to another real team's topic returns no row and classifies as `retired_or_missing` (`team_copy`). No `SELECT *`, no annotation or provenance. The outside-template-team test I asked for exists, for both single (line ~197) and bulk (line ~340), and asserts none of the foreign text is copied. No query is issued when there are no linked default rows.

### Fail closed (S3): pass in code
`readTemplateRows` and `resolveRestoreWording` have no try/catch. In single restore the call is inside the `try`, so the catch rolls back, applies the timing floor and rethrows. Bulk rolls back whole. A read error cannot become `team_copy`. The only `team_copy` fallbacks are data-driven (missing row, invalid row), never error-driven. The `FOR SHARE` and `lock_timeout` requirement was resolved by removing the lock (plain SELECT, no template lock). I accept that: a single READ COMMITTED statement gives a non-torn row version, and restore now has no edge to the #216 writer at all, so there is no lock-wait or deadlock surface. See F1 for the test gap.

### No text in audit rows or logs (S4): pass
- `topic.restored` audit metadata: `{ topic_id, changed_fields }` (field names). Structured event `emitAuditEvent("topic.restored")` carries ids only.
- Bulk audit metadata: `restored`/`skipped` as ids, positions and reason codes, `changed_fields` keyed by topic id (omits unchanged), counts. Skipped names are in the response only, not in `skipped` audit entries. The structured event carries ids and counts.
- 409 message (`restoreRenamedNameActiveMessage`) is built into the response envelope only. No log call includes it. The two names it contains are the caller's own row and the conflicting active topic name that #299 already returns and accepted (threat model (i)).
- Anomaly warning logs `{ teamId, templateTopicId, reason }` with `reason` a code (`invalid_name` etc.). Text-free, and unit-tested not to contain the offending value.
- Integration tests scan the audit JSON for seeded name, prompt, description and annotation strings (single line ~145, bulk line ~315).
- Verified no production reader of `topic.restored` / `topic.defaults_restored` metadata, so no #271 inventory change is needed (consistent with the design record).

### UPDATE separate from SELECT (D8c): pass
Single restore: one SELECT of the target (own team), `resolveRestoreWording` (sentinel read, executes no write), then an UPDATE carrying `$5..$8` as parameters with no sentinel reference. Bulk: same shape with a five-array `unnest`. `restore-wording.ts` contains no topics write. The structural test has an explicit assertion that it is not flagged. The existing #216 scanner is untouched and should stay green.

### Timing and 404 (S6): pass
Order is unchanged: 403, rate limit, `checkWritableTeam` (404), lock gate (409), `checkTopicExistsAndArchived` (404/422), and only then the transaction and the template read. A not-found topic id never reaches the template SELECT, so there is no oracle on template ids. The new catch path now applies `applyTimingFloor` (as bulk does), and the success and 409 paths apply it after the template read, so the lengthened path sits under the floor. A unit test covers the floor on the thrown path (`topics.test.ts` ~2044). A timing test that measures the template-read success path was in tasks 7.9; I saw floor coverage but did not verify it measures the new path specifically (see F1).

### Lock gate and roles: pass
`checkRestoreTopicAuthorization`, `enforceTopicWriteRateLimit`, `checkWritableTeam` and `checkCustomizationLockGate` are unchanged in the diff. There is an integration test that `application_admin` on a locked team gets `409 TOPIC_CUSTOMIZATION_LOCKED` with nothing read or changed (line ~238), and a no-opt-out test (body, header, admin). That backs the threat model claim that #296 is not widened and answers the earlier open question about admin bypass.

### TOPIC-002 `appliedName` (D18)
Read is outside the team lock, uses the same helper (same constant scope, explicit columns), is issued only when an archived linked default exists, and errors propagate (500, no silent fallback). Only the applied name leaves the function. `defaultTopicsNotActive` now returns the template name for archived linked rows; that is the name the team would receive on restore, so no new disclosure. `changedFields`/`wordingSource` are confined to the restore route and helper, enforced by a structural test (`topic-wording-writers-structural.test.ts`), so session and realtime payloads cannot carry them.

### Constants (S2): pass
`SCOPE_STATEMENT` and `RENAME_NOTICE` no longer claim existing teams are unaffected. The rename notice is marked provisional pending the Facilitator/Devon sign-off gate (task 10.3). That sign-off should be confirmed before merge, as the text is admin-facing and affects blast radius judgement.

### Anomalous template rows (S5): pass
The classifier applies the team-side Add limits to the template row; an invalid row is `anomalous`, restores the team copy, and warns once per template id with a code-only payload. No bulk rollback from a bad template row. The validator is deliberately the Add rule, not the stricter #216 admin rule, so rows the team side accepts are not flagged.

### Threat model (HLA 8.1.1)
(d) and (h) updated; (j) added with the four points I asked for: new read-only trust edge with constant scope and explicit columns; pull propagation widening the admin-compromise path to existing teams with mitigations and the no-rollback residual; A1 audit-loss trigger; #296 not widened with admin lock behaviour; annotation mismatch noted as non-security. The statements match what the code does. `docs/deployment.md` and the REST contract are also updated.

## Findings

### F1 (Low): fail-closed is proven at unit level only; no route-level injected-error test
`restore-wording.test.ts` proves `readTemplateRows` and `resolveRestoreWording` propagate errors. I found no route-level test that makes the template SELECT throw during a single or bulk restore and asserts 500, full rollback (no row flipped to active, no audit row) and the floor. The design (D10a) and tasks called for exactly this test. The code is correct by inspection, but this is the property that prevents a silent regression to stale wording if someone later adds a try/catch around the read. Recommend adding it (single and bulk) before or immediately after merge. Likewise confirm 7.8's seeded-text scan includes the 409, skip and injected-rollback paths; I only saw the success-path scans.

### F2 (Low): A1 guard has known evasion shapes
The guard is a literal-SQL regex keyed by enclosing function. It will not catch: `UPDATE topics SET (name, prompt) = (...)` (tuple assignment; the column regex needs `name =`), SQL assembled by concatenation or a variable column name, a writer added inside one of the two allowlisted route handlers (same function key), or writes through an ORM or a stored function. This is an acceptable best-effort tripwire for a team-edit feature that does not exist, and the negative fixtures show it can fail. Optional hardening: add the tuple-assignment form to the regex and its fixtures. Not blocking. Keep the PO confirmation of A1 in the PR body as the design review asked.

## Observations (no action)
- The anomaly `warn` fires per restore request that touches an anomalous template row. An actor with restore rights can repeat it, but it is bounded by the shared topic-write rate limit and the payload is text-free. If an anomalous row is ever found in production, expect repeated warnings until the template is fixed.
- `changed_fields` on bulk is uncapped but bounded by the team's topic count (accepted in design).
- The concurrency test (6.3) exercises a flipping template under 25 restores and asserts a whole version each time. Run once before merge, as already agreed.

## Required before merge
None blocking. Recommended: F1 test, confirm the RENAME_NOTICE sign-off (10.3), keep the A1 PO confirmation in the PR body.
