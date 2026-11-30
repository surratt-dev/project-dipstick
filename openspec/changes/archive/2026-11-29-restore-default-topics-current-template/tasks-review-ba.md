# Tasks Review: Business Analyst (Marcus Delgado)

Scope: do the tasks, taken together, cover every capability in the proposal and the five spec deltas, and is anything lost between requirement and task?

## Verdict

Coverage is good. Every proposal bullet and all five capabilities (`restore-at-current-default-wording`, `restore-topic`, `bulk-restore-default-topics`, `default-topic-provisioning`, `topic-management-screen`) map to at least one implementation task, and the docs, threat-model and PR-body items are all present. The gaps are in verification: several spec scenarios have no named test, and there is one contract inconsistency (wordingSource required vs absent). None need a redesign. I recommend fixing items 1 to 3 before implementation starts, and folding 4 to 9 into the existing test tasks.

## Traceability (proposal bullet to task)

| Proposal item | Tasks |
|---|---|
| Overwrite name/prompt/description on single and bulk, no opt-out | 1.1, 2.3, 3.2, 7.2, 7.6 |
| Preserved: annotation, provenance, template_topic_id, display_order, snapshots, already-active | 2.1, 2.3, 7.2, 7.5, 7.9 |
| `changedFields` / `wordingSource`, field names only | 2.4, 3.3, 5.1, 7.5 |
| Audit shapes (`topic.restored`, `topic.defaults_restored`) | 2.4, 3.3, 7.8 |
| Fallbacks: retired, missing, unlinked, foreign, anomalous | 1.1, 2.5, 7.4 |
| Name rule on applied name; 409 text; bulk skip; duplicate winner | 2.2, 3.1, 3.3, 7.3 |
| `defaultTopicsNotActive` template name | 4.1, 7.12 |
| One plain SELECT, constant scope, fail closed, bulk atomic | 1.1, 3.1, 7.7, 7.9 |
| TOPIC-002 `appliedName` | 4.2, 5.2, 7.13 |
| #216 `SCOPE_STATEMENT`/`RENAME_NOTICE` | 6.1, 6.2, 5.5 |
| Two screen lines | 5.4, 5.5, 7.14 |
| Docs (REST contract, BRD FR-8.6a, use case 08, deployment) | 8.1 to 8.5 |
| A1 recorded and guarded | 7.10, 8.6, 9.1 |
| Threat model amendments | 8.7 |
| Dashboard follow-up note | 9.2 |

## Findings

### Should fix before implementation

1. **`wordingSource` is "required" in tasks but "absent for custom topics" in the spec.** Task 2.4 says add "required `changedFields` and `wordingSource`" and 5.1 says "required fields so no `?? []`". The spec (restore-at-current-default-wording, "A restore reports which fields changed") says `wordingSource` is absent for a custom topic, and the proposal says "defaults only". Typing it as required forces a value for custom topics, and the spec scenario "Custom topic" cannot pass. Restate in 2.4, 3.3 and 5.1: `changedFields` is required; `wordingSource` is optional, present only when `is_default`. The frontend must treat absent as "no line" (the screen spec already says so).

2. **No test for the "custom topic" and "skipped entries carry no signal fields" scenarios.** 7.4 checks that a custom topic issues no template query, but nothing asserts `wordingSource` absent and `changedFields: []` for custom (single and bulk). Nothing asserts skipped entries have no `changedFields`/`wordingSource`. Add both to 7.5 or 7.4.

3. **`defaultTopicsNotActive` scenarios are only partly tasked.** 7.12 covers template name, name-based suppression and duplicate archived rows. The delta spec also has: a custom topic no longer hides a default (the by-link, not by-name, behaviour this change builds on); an archived template default is not listed; another team's linked rows do not affect the read (cross-team isolation); unlinked legacy default lists the template id and TOPIC-005 on that id stays 404; and "if restore is attempted anyway it answers 409 and never a 500". Task 4.1 also says "drop the team-name column", which changes the query, so the existing scenarios are at risk of regression. Add them to 7.12 explicitly.

### Should fold into existing test tasks

4. **TOPIC-002 `appliedName` for an anomalous template row.** The spec says the name is the template's only for an "ACTIVE, valid" template. 4.2 says "valid", but 7.13 lists renamed, custom, unlinked, retired and foreign-linked and omits anomalous. This is also the case where preview and server plan could drift. Add it to 7.13, plus a frontend or integration parity check that `appliedName` equals the name the server plan applies for each class.

5. **Template read timeout.** The spec says "any error or timeout" aborts and never falls back. 7.7 injects an error only. Add a timeout/abort case, or state that the error injection stands in for it.

6. **Unchanged message for custom or unlinked 409.** The restore-topic delta says the message for a non-linked or custom topic is unchanged from today's wording (both placeholders are the row's own name). 2.2 and 5.3 test the linked, renamed case. Add a check that the custom or unlinked message and the client variant (5.3) are unchanged.

7. **Bulk/single/Add name-pair parity with template names.** The "agree on the same name pairs" parity scenario now has to hold for applied names. 7.3 does not mention it, and bulk keeps its own seen-set. Add a parity case with a renamed template name.

8. **Participants-see-nothing.** The screen spec has this scenario. 7.9 covers session payloads in the backend, but 7.14 (frontend) does not. Acceptable if 7.9 is deemed sufficient; say so, or add one line.

9. **Existing concurrency scenarios in the restore-topic delta** (same topic twice, same-named pair, single vs bulk, remove, add) are not in the tasks. They are likely pre-existing and unchanged, but the template SELECT now sits inside that lock path. Add a sentence to 7.9 that the existing concurrency tests are re-run and unchanged, so the omission is deliberate.

### Observations (no action required)

- **Merge gates live in two places.** 5.5 is a task checkbox, but "product owner confirms A1" and "blast radius" appear only in 9.1 (PR body). The proposal calls A1 confirmation a merge blocker, yet no task fails if it is missing. Suggest 9.1 be worded as a gate (named person, date) so it is not skipped.
- **Task placement.** Updating the shared response types for TOPIC-005 and bulk sits in section 5 (Frontend), though the backend tasks 2.4 and 3.3 depend on it. Sequence 5.1 first, or move it to section 1.
- **Product owner's "none planned" for A1** is correctly left unconfirmed; 7.10 and 8.6 are the right mitigation.
- **Plain-language copy.** The two strings are pinned in the spec and 5.4 but not quoted in tasks; fine, as long as 5.5 sign-off is against the spec text.

## Summary

Nothing from the requirements is dropped in implementation tasks. The losses are in the tests: items 1 to 3 should be corrected now, since item 1 would cause an implementer to build something that contradicts the spec.
