# Design review: reconcile-topic-text-limits (#326)

Reviewer: Marcus Oyelaran, Full Stack Engineer
Verdict: **Implementable, with fixes.** The boundaries are clean and the technology choices are practical. I found two correctness gaps (E1, E2) and one task-list gap (E3) that should be fixed in the artifacts before apply. The rest are clarifications.

I checked each assumption against the code in `packages/`.

## What matches the code

- **The drift is real and in the places named.** Team limits are `TOPIC_NAME_MAX`/`TOPIC_PROMPT_MAX`/`TOPIC_DESCRIPTION_MAX` (100/500/500) in `backend/src/sessions/topic-field-validation.ts`, counted with UTF-16 `.length`. The same numbers are repeated in the three message strings. Frontend repeats them in `pages/addCustomTopic.ts` (`NAME_MAX_LENGTH` etc.) and in `SERVER_FIELD_MESSAGES`. Template limits are 60/400/800 in `default-topic-validation.ts`, counted with `codePointLength`.
- **Only the description violates the invariant today.** The restore classifier already calls `firstInvalidTemplateField`, which uses the 800 code-point rule for the description. So an 800-code-point template description is not misclassified as `anomalous` on `main`. Name and prompt, however, go through `isValidTopicName`/`isValidTopicPrompt` (UTF-16). The proposal's emoji argument (a 400-emoji prompt is 800 units, which fails the 500 rule) is correct. The unit change is required, as the proposal says.
- **Restore writes come from the classifier, not the route.** Single restore (`routes/topics.ts` ~1776), bulk restore (~2008) and the TOPIC-002 `appliedName` preview all use `resolveRestoreWording` / `classifyRestoreRows`. The UPDATEs take `appliedName`/`appliedPrompt`/`appliedDescription` as parameters.
- **Bulk path.** `planDefaultRestore` normalizes names with `trim().toLowerCase()`, so trimmed applied names do not change its behaviour. The bulk UPDATE's `IS DISTINCT FROM` check compares stored against written values. That stays consistent with trimmed `changedFields`, because team names are stored trimmed by Add.
- **Shared package.** `@dipstick/shared` is built by `tsc` to `dist`. Frontend resolves it to `src` through a vite alias and a tsconfig path. Backend resolves it through `dist` (`package.json` exports). Constants already travel this way (`TOPIC_WRITE_RATE_LIMIT_*`, `MAX_ANNOTATION_LENGTH`), so a new constants file is the established pattern. No import cycle is possible, because shared imports nothing from either package.
- **Copy-on-create and assign-defaults** copy in SQL with no validation (`default-topics.ts`). They accept 800 today. AC-7 is a test-only item.
- **Display safety.** No DB length constraint exists on `first_session_description` (`text`, migration 2). Migration 19 documents that no CHECK was added, so raising the limit needs no schema change.

## Findings

### E1. Trailing whitespace is not bounded on the stored description (must fix)

D4 and task 4.2 say length is evaluated on the **trimmed** value while the **submitted (untrimmed)** description is stored. Today the check is on the raw value (`raw.length <= 500`), so the stored size is bounded. After this change a description of 800 code points plus any amount of whitespace passes. The Fastify body limit is 1 MiB, so about a megabyte of trailing spaces or newlines can be stored per topic. Rendering paths pass the column through. The proposal says "no surface truncates below 800", but nothing bounds the stored size either.

Fix, either one:
- trim the description on write. This is simplest and matches name and prompt. It also makes the "stored as submitted" and "description written and compared as stored" asymmetries disappear. Restore already compares the description as stored, so it is unaffected.
- or keep storing as submitted and also reject a raw value over a hard cap, for example UTF-16 length over `2 x limit`. That is the same bound the form's `maxLength` uses.

I recommend trimming. The proposal records "left as submitted" as an explicit decision, so this needs a call from the owner, but it is a one-line change and removes a real hole.

### E2. The restore classifier's name/prompt rule is ambiguous (must fix)

The proposal says restore validates the template row's name and prompt with **team rules**. D5 and task 2.4 say "validate name/prompt of the template row with **template** limits in code points". These differ: 60/400 versus 100/500. Stricter limits would make a stored template row of 61 to 100 characters, or 401 to 500, `anomalous` where it is not today. Seed rows in migrations 4 and 11 predate the #216 admin validator. The CI invariants checker (`findDefaultRowViolation`) is said to hold them to the template rules, but I did not verify every seed prompt.

Recommendation: the classifier should apply the **team** limits in code points. That is the question it exists to answer: "would the team-side rules accept this text". The invariant guarantees that anything passing the template rules passes this. It also does not newly flag any existing row. Say so in D5 and task 2.4, and remove "template limits" there. Keep the 4.5 blank-name case.

### E3. `codePointLength` is not in shared, and no task adds it (must fix)

D4 refers to "the shared `codePointLength`". It exists only in `backend/src/sessions/default-topic-validation.ts`. The frontend cannot import it. Task 3.1/3.2 therefore has nothing to import, and a second copy would recreate the drift this change removes.

Fix: add task 1.1b. Export `codePointLength` (and a `limits`-aware helper, if wanted) from `packages/shared/src/types/topic-limits.ts`. Have `default-topic-validation.ts` re-export it so existing backend imports and the test at `default-topic-validation.test.ts:12` keep working. Add a shared test for an astral character, a ZWJ sequence, and a lone surrogate (each unit counted as 1, as the spec says).

### E4. Do a cheap size check before spreading the string (should fix)

`[...s].length` allocates an array of one entry per code point. With no body cap other than 1 MiB, the route would allocate hundreds of thousands of entries per request before rejecting. The route is rate-limited, so this is not an attack path, but the fix is free. Reject first when `s.length > 2 * max`. This is correct because a code point is at most 2 UTF-16 units, and it mirrors the form's `maxLength` rule. Put this in the shared helper, for example `exceedsLimit(trimmed, max)`. Trim first. The trim also allocates, so apply the 2x check to the raw value before trimming only if E1's cap option is chosen.

### E5. Build order and stale `dist` (note in tasks)

Backend and its tests read shared through `dist`. After task 1.1, `npm run test -w packages/backend` without a prior `npm run build -w packages/shared` fails with an `undefined` import, for example `TEAM_TOPIC_LIMITS`. Root `npm test` and CI already build shared first (`ci.yml` line 60), so CI is fine. Add one line to the PR note and to task 1.1: rebuild shared before running backend tests locally. `shared/src/__tests__/index.test.ts` pins parts of the export surface, so check whether it needs the new export added.

### E6. Frontend `maxLength = 2 x limit` is workable, with one regression to state

It is correct and the best option with a native input. One behaviour change should be stated openly in the proposal and PR note. A name can now be typed up to 200 characters, with a visible counter above the limit and an inline error, where the browser used to stop at 100. That is a deliberate trade, but it is a change for every user, not only emoji users. Tasks 3.2/4.7 cover the mechanics. Also needed in 3.2:
- `validateAddForm` currently checks required fields only. The over-limit check has to be added there (or wherever submit is gated), and it must use the same shared count as the counter. Name the function in the task.
- `SERVER_FIELD_MESSAGES` contains literal limits (100/500/500). Task 3.3 covers it, but call out that this constant must become a function or template of `TEAM_TOPIC_LIMITS`.
- Counter threshold: `shouldShowCounter(length, limit)` is `length >= limit * 0.8`. Feeding it the code-point count of the trimmed value works unchanged. The test in 4.7 for "exactly at the limit has normal styling" needs the Counter component's over-limit styling to compare with `>`, not `>=`. Check it.

### E7. Message derivation (AC-9)

`TOPIC_NAME_MESSAGE` and the other two are plain string constants. Turning them into template strings built from `TEAM_TOPIC_LIMITS` is trivial, but `routes/__tests__/topics.test.ts` and `topic-annotation.test.ts` pin the old text. Expect the existing assertions on "at most 500 characters" to change to 800 for the description. The `restore-wording.test.ts` assertions at lines 47 and 158-159 ("d".repeat(501) is invalid) also change. List these in task 4 so the apply step does not treat them as regressions.

### E8. Restore trimming can live in one place

Task 2.4 says to change `restore-wording.ts` and the restore UPDATEs in `routes/topics.ts` (single and bulk). The UPDATEs already take the classifier's applied values as parameters. Changing the classifier (`appliedName: tpl.name.trim()`, `appliedPrompt: tpl.prompt.trim()`, and the two comparisons) fixes single restore, bulk restore and the TOPIC-002 preview in one place, which is the stated purpose of the classifier. Reword 2.4 so no route edit is implied. Then add a test that the TOPIC-002 `appliedName` is trimmed too, since that surface also feeds the `planDefaultRestore` same-name check.

### E9. Smaller points

- **Error path for a null-description edge.** `isValidTopicDescription` accepts `undefined`/`null`. A whitespace-only string passes and is stored as `"   "`. If E1 trims on write, decide whether an all-whitespace description stores `null`. I suggest yes.
- **Rollback note is correct but narrow.** Descriptions of 501 to 800 added after deploy stay valid. A rolled-back build rejects them only on re-Add. Nothing reads them back through the team validator, so the claim holds. I confirmed `GET /topics` and the begin-voting builder do not validate.
- **`DEFAULT_LIMITS`** also holds `minActive`/`maxActive`. Only `nameMax`/`promptMax`/`descriptionMax` should come from `TEMPLATE_TOPIC_LIMITS`. Task 2.3 already says the `limits` payload is built from it. Keep the non-text fields where they are.
- **Task 2.5's grep** for literal 100/500/800 will hit the annotation limit (500), the `MAX_ACTIVE_DEFAULTS` value and unrelated numbers. The task already says only the annotation limit and the 2x bound may remain. Add the other expected hits so the grep is usable as a gate.

## Summary of requested changes to the artifacts

1. Decide E1 (trim on write, or cap raw length). Update D4, the add-custom-topic spec and tasks 2.1 and 4.2.
2. Resolve E2: the classifier uses team limits in code points. Update D5 and task 2.4.
3. Add task 1.1b for a shared `codePointLength` with a re-export from the backend module (E3).
4. Add the early length check (E4), the local rebuild note (E5), the frontend regression statement and the named gate function (E6), the list of existing tests to update (E7), and reword task 2.4 (E8).

None of this changes the design's direction. The chosen option, the invariant, shared constants, and code points all stand.
