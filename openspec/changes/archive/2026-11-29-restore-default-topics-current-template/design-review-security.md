# Design Review: Security (Tomás Ferreira)

Change: restore-default-topics-current-template (#310)
Reviewed: design.md, proposal.md, spec 104 (template read and locking), tasks 6.x. Spot-checked `template-writer-scanner.ts`, `default-topic-maintenance.ts` (header, SCOPE_STATEMENT, RENAME_NOTICE) and `lockTeamTopics`.

## Verdict

Approve with conditions. The change adds no new authentication surface and no new write path into the template team. It does add the first cross-team READ of template rows from a team-scoped request, and it turns template text into content that flows into a real team's rows. Four items need to be closed in the design or spec before implementation (S1, S2, S3, S4). The rest are tasks or accepted risks to record.

## Authentication and authorization

- No change to OIDC, token validation, session or WebSocket handling. Nothing here touches the multi-provider requirement.
- Authorization stays at the API layer (standing-facilitator-or-admin, customization lock, CSRF, rate limits, timing floor). The design says "unchanged"; test 6.8 covers it. Good.
- The overwrite is a pull from a fixed, server-chosen source (sentinel team). The client supplies no template id and no text. Task 6.6 (no-opt-out variants) is the right negative test. Keep it.

## Findings

### S1 (Medium): The sentinel scope of the template read must be a constant, not data, and the spec must say so
`template_topic_id` is row data. The SELECT is safe only because it also filters `team_id = <sentinel>`. Spec 104 says "restricted to the template (sentinel) team", but the design does not say the sentinel comes from `DEFAULT_TOPICS_TEAM_ID` and never from the request, the team row or the linked row. The #216 scanner explicitly cannot detect a sentinel arriving via a runtime variable.
- Require: the sentinel in this SELECT is the `DEFAULT_TOPICS_TEAM_ID` constant.
- Require a test: a team row whose `template_topic_id` points at another real team's active topic is treated as retired/missing (`team_copy`, no foreign text copied). Task 6.4 lists retired, missing and unlinked, but not "linked to a row outside the template team". D10 claims it; nothing tests it.
- Select an explicit column list (name, prompt, first_session_description). Do not `SELECT *`, and never read or copy the sentinel row's annotation or annotation provenance.

### S2 (Medium): #216 admin-facing statements become false and the threat model is not in the doc list
`SCOPE_STATEMENT` ("Applies to teams created from now on. Existing teams keep their current topics.") and `RENAME_NOTICE` ("The rename does not change any team's topics.") are returned verbatim to administrators on every template write. After this change an admin edit does reach existing teams, lazily, on their next restore. An admin relying on those statements to judge blast radius is misinformed. This is a trust-in-the-control problem, not cosmetic.
- Require updating both constants (and their tests) and the DEFTOPIC "Accepted consequences" text, with admin-facing wording agreed with the Facilitator and Devon.
- The Impact list names the REST contract, BRD and use case 08, but not the threat model. Add it (see Threat model below).

### S3 (Medium): Failure mode of the template read must fail closed, with a lock timeout
D8 takes `FOR SHARE` on template rows while holding the team advisory lock. The #216 writer uses `lock_timeout` 3s and `statement_timeout` 10s. The design sets no timeouts for restore and does not say what happens when the template SELECT errors or times out.
- Require: any error or timeout on the template read aborts the restore (5xx/retry, bulk rolls back whole). It must NOT be classified as "retired or missing" and fall back to `team_copy`. D10's fallback is fail-open if the error path is not explicit; the result would be a silent stale-wording restore, which is the exact defect #310 fixes.
- Require a lock_timeout on the restore transaction so a long admin write cannot pin team locks and request workers. Facilitator-driven restore spam is already limited by rate limits.
- The no-cycle argument in D8 is sound as written (writer holds sentinel lock plus template row locks and never waits on a team lock; restore holds team lock and waits only on template row locks). Name the row-lock edge explicitly in the argument, since the current text only discusses advisory locks. Not testing it separately is acceptable.

### S4 (Medium): Audit and log redaction needs a defined, tested surface; #271 entry is vague
D3 and the no-topic-text rule are right: field names only, and ids as keys. Gaps:
- The new 409 message contains template name and clicked name. State that this text is response-only and that neither the request logger, the error logger nor `emitAuditEvent` records the message or the response body. The bulk `skipped` entries carry the template name: response-only, never in audit metadata.
- Task 6.7 ("a scan for seeded name, prompt and description text finds none in audit rows or logs") is good. Extend it to the 409 path, the bulk skip path and error paths (injected rollback), since those are where messages tend to get logged.
- "Update the #271 audit inventory entries" is under-specified. The #271 test is about audit_log readers filtering by exact operation. Task 6.7 should name the readers of `topic.restored` and `topic.defaults_restored` metadata (if any), confirm none parse metadata by key presence, and pin the new shape (`changed_fields` always present on single; id-to-names object on bulk with empty ids omitted). If there are no readers, record that in the inventory instead of leaving it implicit.
- A denied or 409 restore writes no audit row (D6). That is consistent with #299, but state that it is deliberate. Authorization denials continue to use the existing `attemptedOperation` path.
- Forensics gap (accepted, D17): the overwritten team text is not recorded. Given A1 the replaced text equals the original seed or an earlier template value, so it is reconstructable from template history. If A1 breaks, this becomes a real audit loss. Record that in the A1 trigger.

### S5 (Low-Medium): Template text is copied without re-validation
`template-anomalies.ts` exists, which implies legacy or anomalous template rows can exist. Restore copies name/prompt/description into team rows. If a template row violates a team-row constraint (length, blank name, check constraint), a bulk restore rolls back entirely, which is a self-inflicted denial for every team with that default. Design covers "blank template name evaluated like any name" but not other anomalies.
- Decide and document: either restore validates the template values against the same rules as #216 and treats an invalid row as `team_copy` with a warning to operators (not the user), or it is accepted that anomalies abort. Do not leave this implicit.

### S6 (Low): Template-id 404 and timing floor
The TOPIC-005 template-id 404 must remain indistinguishable from other not-found responses (no oracle for template row ids). Confirm the row lookup still scopes to the request's team before the template read, and that the new SELECT is not reached for a not-found id. The added SELECT lengthens the success path only. Confirm the timing floor still covers it (task 6.8 lists the floor; make sure the test measures the new path).

## Data access boundaries

- Cross-team read of template rows: template content is organization-wide default wording, not team-confidential. Reading it from a team-scoped request is acceptable provided S1 holds (constant scope, explicit columns, active only). It is a read with no side effects other than the FOR SHARE row lock.
- Information flow out: team members see template wording only for rows linked to their team, which they would receive anyway on team creation. `changedFields` and `wordingSource` reveal only that the template changed, not what. No leakage concern. Confirm session view payloads omit them (spec does; keep the test).
- #188 `checkWritableTeam`: agree it is untouched. It inspects only the request's team id. This change never writes the sentinel.
- #216 structural test: agree it should pass unchanged, with one implementation constraint. The scanner flags a topics write whose statement or executing call references the sentinel. Therefore the restore UPDATE must not be a single `UPDATE topics ... FROM topics tpl WHERE tpl.team_id = <sentinel>` statement. Keep the two-step shape in D8 (SELECT, then UPDATE with values as parameters), and state this as a design constraint so a later "simplification" to one statement does not trip the guard. Also keep the SELECT's sentinel reference out of any helper that also executes a topics write.
- Another actor: `application_admin` can already write canonical topics into a locked team (#296 threat model). Confirm whether admin restore bypasses the customization lock. This change should not widen that. Restore from the template overwrites with canonical text only, which is the same kind of write #296 accepted. Say so in the threat model update rather than leave it to inference.

## Threat model impact

Add or amend entries:
1. New trust edge: team-scoped restore reads sentinel rows (read-only, constant scope).
2. Template integrity now propagates to teams on restore (pull propagation). A malicious or mistaken template edit by an admin reaches existing teams lazily, with no per-team approval. Admin compromise already implies new-team propagation; this widens it to existing teams. Mitigations: #216 validation and audit on template writes, field-names-only audit on restore, no opt-out by design. Residual: no rollback of replaced text (D17).
3. Annotation mismatch with new wording: integrity-of-meaning, not a security finding. No action.
4. Update #296 entry to note restore text source.

## Decisions deferred or implicit that need an owner

| # | Item | Status |
|---|------|--------|
| 1 | A1 (no team-side edit path) | Explicit, unguarded unless 6.9 lands. Acceptable if the PR body carries the PO confirmation. I would prefer 6.9 be promoted to gating if it is cheap; the scanner already exists. |
| 2 | Fail-closed on template read error (S3) | Implicit. Make explicit. |
| 3 | Restore lock_timeout (S3) | Missing. |
| 4 | SCOPE_STATEMENT / RENAME_NOTICE truth (S2) | Missing from scope. |
| 5 | Threat model update (S2) | Missing from Impact. |
| 6 | Anomalous template rows (S5) | Implicit. |
| 7 | Whether admin restore bypasses the customization lock | Implicit. Confirm and record. |
| 8 | Concurrency test 6.10 non-gating | Accepted. Argument in D8 is sound; I would still run it once before merge since it is the only evidence of non-torn reads. |
| 9 | Deadlock untested | Accepted with the row-lock edge named. |
| 10 | Rollback absent (D17) | Accepted, recorded. |

## Required before implementation

1. Add S1 (constant sentinel, explicit columns, outside-template-team test) to design and tasks.
2. Add S3 (fail closed, lock_timeout) to D8/D10 and a test with an injected template read error.
3. Add S2 (update #216 constants and DEFTOPIC text; add threat model to docs).
4. Tighten task 6.7 per S4 and record the two-step UPDATE constraint (structural test) in D8.

S5 and S6 can be handled as tasks during implementation.
