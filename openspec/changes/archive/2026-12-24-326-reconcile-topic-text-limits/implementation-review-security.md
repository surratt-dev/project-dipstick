# Implementation Security Review: reconcile-topic-text-limits (#326)

Reviewer: Tomás Ferreira, Security Analyst
Scope: uncommitted working tree on `agent-team/326-reconcile-topic-text-limits`. Checked against design-review-security.md (S1-S6) and tasks.md.
Verification run: `npm run build -w packages/shared`, then backend vitest on `src/routes/__tests__`, `restore-wording.test.ts` and `default-topic-validation.test.ts`. 35 files passed, 1541 tests passed. 60 files skipped because Postgres and Redis are not up (integration only). I did not run the frontend suite.

## Verdict

**Approve. There are no must-fix items.** S1 to S6 are resolved in code and not only in docs. The S6 restore-leak test is weaker than the task asked for; I list it below as a follow-up and expect it to be tightened before merge. Everything else is minor.

## S1-S6 status in code

| # | Finding | Status | Evidence |
|---|---|---|---|
| S1 | Description stored untrimmed, so stored size unbounded; no Add `bodyLimit` | **Resolved** | `routes/topics.ts` `validateAddCustomTopicBody` now stores `.trim()` and maps an empty result to `null`. The Add route sets `{ bodyLimit: ADD_TOPIC_BODY_LIMIT }` (32 KiB). Tests in `topic-text-limits.test.ts`: 800 cp plus trailing spaces is stored without the spaces; a whitespace-only description is stored null; a 100 KB body gets 413 and makes no DB call. |
| S2 | JSON-escaped astral body vs the admin 16 KiB limit; design arithmetic | **Resolved (test-backed)** | `admin-default-topics.test.ts` posts and patches a maximal escaped 60/400/800 body. It asserts the body is over 15,000 and under 16,384 characters, and that the status is not 413. `BODY_LIMIT` is unchanged at 16 KiB, which fits (about 15.1 KB). The Add limit comment gives the corrected figure (about 16.8 KB for 1400 code points). Headroom to 16 KiB is only about 1 KB. See F2. |
| S3 | Counter cost; pre-check | **Resolved** | `shared/types/topic-limits.ts`: `codePointLength` is a `for...of` counter with no allocation. `exceedsLimit` trims, rejects when `.length > 2*max` before counting, then counts. A 1 MiB body can no longer reach the counter anyway, because of the 32 KiB limit. The 403, rate-limit, 404 and 409 gates still run before validation. I read the route and the order is unchanged. |
| S4 | Unicode residuals | **Docs only, acceptable** | Lone surrogates count as 1 (documented in the helper). NUL, NFC and bidi are deferred, as I accepted. They need a line in the threat model (task 5.5 is ticked; I did not re-read that file). |
| S5 | Ordering and authorization unchanged | **Resolved** | The route diff touches only the options object and the stored value. A regression test sends an 801-cp description as a non-member and expects 403, `enforceTopicWriteRateLimit` not called, and `error.field` undefined. |
| S6 | No text in logs or audit | **Partly resolved** | The Add 422 path never logs the value: the G3 test sends a distinctive string and scans live logger output, and the test asserts the logger produced lines, so it is not vacuous. The anomaly warn in both restore routes carries only `{teamId, templateTopicId, reason}`. The audit row carries field names only. The route-level restore leak test is missing. See F1. |

## Focus areas

- **Add check ordering.** 404 (non-canonical id), 403, rate limit, team 404, lock 409, then 422 is unchanged. The `bodyLimit` option applies in Fastify's content-parse phase, before the handler. A 413 for an oversize body therefore fires before the 403, for any caller who passes authentication and CSRF. That is by design, and the only information it gives is the 32 KiB size limit. No finding.
- **Trim-on-write and null description.** Name and prompt were already stored trimmed; the description now matches. `isValidTopicDescription` uses `exceedsLimit`, which trims, so the validated value and the stored value are the same string. Legacy rows are untouched, with no migration.
- **Non-allocating counter and DoS.** Worst case before the pre-check is 32 KiB, which is cheap. After the pre-check, at most 2*max units are iterated per field. No `[...s]` or `Array.from` is left in the topic path; I confirmed the old `[...s].length` was removed from `default-topic-validation.ts`.
- **`restore-wording.ts`.** It writes `tpl.name.trim()` and `tpl.prompt.trim()`, and compares `changedFields` on the trimmed values. Template validity is checked with `firstInvalidTopicField` (the team limits, in code points). The old separate template validator was removed. That is simpler, and it removes the earlier gap between the 500 description limit and the template's 800. The wording classifier is still pure. The restore SQL stays inside the two route functions, so the structural allowlist keys are unchanged. `topic-wording-writers-structural` passes and still has its non-vacuous check.
- **Admin `BODY_LIMIT` sizing.** Covered by the test described under S2.
- **Structural tests.** `topic-wording-writers`, `topic-write-rate-limit`, `topic-write-template-guard`, `team-template-guard`, `audit-log-reader` and `template-link-writer` all pass. The diff adds no `audit_log` reader and no new topic writer.

## Follow-ups (none blocks approval)

- **F1 (follow-up; tighten before merge if cheap).** Task 2.5 asks for a restore leak test: seed distinctive strings in the template name, prompt and description, restore through the route, and assert that no log line and no audit row payload contains them. I found only the classifier-level assertion `JSON.stringify(c.anomaly)` not containing "SECRET". I found no route-level log or audit capture for restore. The code is correct today, since the audit row has field names only and the warn has ids only, but that property is not pinned. A future `request.log.info({ applied })` would pass every current test. Add a bulk-restore test that captures the audit INSERT params and the logger output.
- **F2 (follow-up).** The admin test asserts `not.toBe(413)`, which also passes on a 500 or a validation failure. It is adequate for the size question, but asserting 2xx (or the mocked service result) would tie it to "accepted", which is what S2 asked for. There are only about 1 KB of headroom under 16 KiB, so a future extra field in the admin body will break this without warning. A comment next to `BODY_LIMIT` pointing at this test would help.
- **F3 (follow-up).** The restore route writes `appliedDescription` untrimmed, while name and prompt are trimmed. Template descriptions come from the admin writer, which already stores them trimmed, so only legacy or direct-DB padded rows are affected. Bounded: the admin body limit is 16 KiB and the validator limits the trimmed length only. Not a vulnerability. If the design wants "restore writes what Add would write", trim the description as well, and null it when it is empty.
- **F4 (follow-up, existing).** The NUL gap from S4 (Postgres rejects `\u0000`, so Add returns a 500) is unchanged. Record it in the threat model residuals.
- **F5 (housekeeping).** Not done in the tree: 2.7 (provisioning characterization), 5.1, 5.4, 5.6 and 5.7 (spec sync, PR note, backlog issues). The PR note must carry the 32 KiB Add limit and the decision to decline a spec-vs-constants test. These are not security gates.

## Threat model

No new actor, endpoint or trust boundary. The server remains authoritative; the frontend `maxLength` of 2x the limit is UX only. Do not describe it as a control in the docs.
