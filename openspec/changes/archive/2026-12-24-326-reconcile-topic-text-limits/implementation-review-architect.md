# Implementation review: reconcile-topic-text-limits (#326)

Reviewer: Ingrid Sollenberger, Solution Architect. Scope: uncommitted working tree against design.md, tasks.md and the spec deltas. I did not run the suites; I read the diff, the migrations and the tests.

## Verdict

**Approve with one small must-fix** (user-facing copy for the Name/Prompt over-limit message diverges from the spec and duplicates a message table). Everything else is follow-up. The architecture matches the design:

- One definition of the limits in `packages/shared/src/types/topic-limits.ts`, exported through `index.ts`.
- The backend validator, `DEFAULT_LIMITS`, the classifier and the frontend form all consume it.
- The invariant `TEMPLATE <= TEAM` holds: 60/400/800 against 100/500/800.
- `codePointLength` has one implementation, in shared. The backend re-export is retained as designed.
- The classifier change stays in the pure module `restore-wording.ts`. No route SQL moved, so the writer-structural allowlist is untouched.
- The Add route has a named `bodyLimit` (32 KiB) and an unchanged check order. A non-member regression test is present.
- Trim-on-write is in `validateAddCustomTopicBody` and covers all three fields. A description that is empty after trim becomes `null`.
- The topic-field validators use `exceedsLimit` (trim, pre-check at 2x, then count).

## Reported deviations

### (1) Add 413 shape differs from the admin `BODY_TOO_LARGE` envelope. Accept; follow-up.

The admin envelope exists only because `admin-default-topics.ts:370` installs a plugin-scoped `setErrorHandler`. No error handler covers `routes/topics.ts`, so its 413 is Fastify's default `{statusCode, code: "FST_ERR_CTP_BODY_TOO_LARGE", error, message}`. That is the same shape every other team route already returns at its 1 MiB limit. `topics-bulk-restore.test.ts:439` accepts it, and the REST Contract (L735) promises only "`413`".

- The default body contains no request text, so there is no leak.
- Design D4 said the task "verifies the response matches the admin routes". That check was not met as written, and the PR note should say so.
- Follow-up: a team-route error handler producing a project envelope with `code: BODY_TOO_LARGE`. This is a cross-route change and out of scope for #326.
- Follow-up: pin the 413 shape in `topic-text-limits.test.ts:235`, which currently asserts only the status. Assert that the body does not echo the submitted text.

### (2) No test pins the migration seed rows as non-anomalous. Figures verified; test gap is follow-up (cheap, do it if touching the file).

I parsed the sentinel-team rows from the migrations.

| Migration | Rows | Max name | Max prompt | Max description |
|---|---|---|---|---|
| 11 (live set) | 12 | 36 | 61 | 262 |
| 4 | 6 | 16 | 58 | 262 |

Migration 11 deletes migration 4's rows, so the live set is migration 11's. Design D5 and task 2.5 cite 36/61, which matches the live set.

- These are far under both the template and the team limits, and descriptions are well under 800.
- Task 2.5 required a classifier test that "the seeded names/prompts of migrations 4 and 11 are never anomalous". It is absent.
- A pure test is easy: parse the migration SQL, or embed the 12 rows, and assert `classifyRestoreRows` never returns `anomalous` for them.
- Not blocking. The figures are correct and no code depends on the test, but the task text should either be met or have its tick explained in the PR.

### (3) `firstInvalidTemplateField` / `isValidTemplateDescription` removed. Accept; clean.

I grepped `packages/`, `docs/`, `requirements/` and `openspec/specs` for `firstInvalidTemplateField`, `isValidTemplateDescription` and `TOPIC_(NAME|PROMPT|DESCRIPTION)_MAX`. There are no references outside `openspec/changes/` prose (design.md, tasks.md and the review notes), and that prose is fine. The only caller, `restore-wording.ts`, now uses `firstInvalidTopicField`. Collapsing the two functions is correct now that both description limits are 800.

### (4) Live inline over-limit errors while typing. Accept the behaviour; the copy is a must-fix.

The live error is consistent with the spec scenario "801 emoji ... message is shown, and Submit sends no request", and an explicit field error (from submit or the server) takes precedence. `validateAddForm` and the live path share `overLimitMessage`, so they cannot drift from each other.

**Must-fix.** `overLimitMessage` returns "Keep the name to 100 characters or fewer." and "Keep the prompt to 500 characters or fewer.". The spec (topic-management-screen scenarios "Name and Prompt over-limit values are blocked" and "Name typing stops at 200") requires "Enter a topic name of up to 100 characters." and "Enter a prompt of up to 500 characters.". Those strings already exist in `SERVER_FIELD_MESSAGES`, and the description string is identical in both places. Fix: make `overLimitMessage` return `SERVER_FIELD_MESSAGES[field]`. That meets the spec, removes the duplicated copy, and keeps one message per field whether it comes from the client or the server. No test currently asserts the "Keep the name/prompt" text, so nothing else needs to change. Add assertions for the spec strings on Name 101 and on Name 150.

### (5) No test of the `maxLength` paste exception. Accept.

The attribute values 200/1000/1600 are pinned (`TopicManagementPage.add.test.tsx:230-233`). jsdom does not enforce `maxLength` on programmatic input, so a paste-cut test would prove nothing. The exception is UX only and the server is authoritative. No action.

## Unticked tasks

- **2.7 (provisioning characterization, AC-7): not legitimately deferred; follow-up.**
  - It was planned as a green-on-arrival test with no production change, and no such test exists.
  - The risk is low, since provisioning copies unchanged and the invariant guards the data. The task explicitly says no code change is needed.
  - Either add the two tests (team creation and assign-defaults copying an 800-code-point description and a 400-emoji prompt) before merge, or state in the PR that AC-7 rests on the invariant test alone. I prefer adding them.
- **5.1 and 5.4 (delta sync, post-sync spec check): legitimately deferred.** They belong to archive and need the sync first. At archive, check specifically that `restore-at-current-default-wording` loses its "no trim" sentences.
- **5.6 and 5.7 (PR note, backlog issues): legitimately deferred.** They are PR-time work. The PR note must now also record the 413 shape difference from (1).

## Other observations (no action required)

- The D7 admin body-limit test passes without raising `BODY_LIMIT`. The worst case is about 15.1 KB against 16 KiB. The margin is thin but real; the test guards it.
- The Counter uses `length > limit` for error styling, as the design required.
- Task 2.6 is ticked and its test exists (`admin-default-topics.test.ts:327`).

## Classification summary

| Item | Class |
|---|---|
| `overLimitMessage` copy for name/prompt: use `SERVER_FIELD_MESSAGES` and assert the spec strings | **Must-fix** |
| Add seed-row non-anomalous classifier test (task 2.5) | Follow-up (cheap, preferably in this PR) |
| Provisioning characterization tests (2.7) | Follow-up (preferably in this PR) |
| Pin the Add 413 shape and add a team-route envelope | Follow-up (note the deviation in the PR) |
| Paste/`maxLength` behavioural test | None |
