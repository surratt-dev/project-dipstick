# Tasks review: Solution Architect (Ingrid Sollenberger)

Scope: task ordering against architectural dependencies, and tasks that should be split or reordered. I did not review the domain model, UX copy or the ritual. Reviewed against `design.md` and `proposal.md`.

## Verdict

The design is sound. Its seams are the right ones: one shared helper, a planner that does not change, and a read-only template edge. The task list is organised by topic rather than by dependency, though. Done top to bottom, it has these problems:

- Backend sections 2 to 4 use things that sections 5 and 8 define.
- The shared helper in task 1.1 cannot serve one of its own callers (task 4.2).
- The test section trails the code, so the suite is red from task 2.1 to task 7.1.
- A merge gate sits in the middle of the frontend work.

Recommend reordering and four splits (below). I found no design-level blockers.

## Blocking findings (fix before implementation starts)

### B1. Helper 1.1 cannot be called from TOPIC-002 (task 4.2)

- Task 1.1 defines the helper as running "inside the team transaction after `lockTeamTopics(team)`".
- Task 4.2 is `GET /topics/all`. It is a read with no team lock, and it needs the same classification: "ACTIVE valid template topic, else own name".
- Design D18 says the preview must not drift from the server plan. That holds only if the anomaly and retired rules are identical in both places. Task 4.2 describes its own query and says nothing about reusing the validator or classifier. That is how the drift D18 exists to prevent would creep in.
- Split 1.1 into:
  - **1.1a** A pure classifier. It takes archived default rows and the template rows already fetched, and returns the class, the applied name/prompt/description, `changedFields` and `wordingSource`. It does no I/O and has no lock precondition. It reuses the add-custom-topic validator and the operator-warning hook.
  - **1.1b** The template read, a single constant-sentinel plain SELECT, as a function that takes a queryable. It carries no lock assumption. The restore path calls it inside the lock, and TOPIC-002 calls it outside any lock.
  - **1.1c** The restore wrapper, which composes a and b, with the "no topics write in this module" property.
- Task 4.2 then consumes 1.1a and 1.1b, and says so explicitly. Make 4.2 depend on 1.1.

### B2. The validator's location is unverified (task 1.1)

- The helper lives in `sessions/` and must "reuse the add-custom-topic validator". If that validator sits in `routes/topics.ts`, `sessions/` would import from `routes/`, which inverts the layering.
- Add a prerequisite task 0.1: locate the validator. If it lives in `routes/`, extract it to a shared module (or `sessions/`) with no behaviour change, and run the existing add-topic tests before building anything on it.
- Task 1.1 should name its import source.

### B3. Shared types come after the code that needs them

- Task 5.1 (shared response types) sits in the Frontend section. Tasks 2.4, 3.3 and 4.2 all emit the new fields (`changedFields`, `wordingSource`, `appliedName`). The backend therefore needs those types first.
- Task 4.2 already says "update shared `GetAllTopicsResponse`", which duplicates 5.1.
- Move 5.1 to the top as task 0.2, ahead of sections 2 to 4. Remove the update clause from 4.2.
- Add the TOPIC-005 and restore-defaults response types explicitly. 5.1 lists them, but the backend tasks do not reference them.

### B4. Tests trail the code, so the suite is red mid-stream

- Task 7.1 admits that mocked-DB route tests "shift when a linked-default restore adds the template SELECT". Those tests break the moment task 2.1 lands. Nothing repairs them until section 7.
- Fold 7.1 into the sections that cause the break:
  - Fix the single-restore mocks inside section 2.
  - Fix the bulk mocks inside section 3.
- Do the same for the matching new tests: 7.2 to 7.9 map to sections 2 and 3, 7.12 to 4.1, 7.13 to 4.2, and 7.14 to the frontend tasks. Add a test to each implementation task, or add "tests green" as the closing sub-item of each section.
- Add unit tests for the 1.1a classifier in section 1 (anomaly, foreign link, NULL description, case-only change). Today the classifier's only coverage is indirect, through route tests in section 7.

### B5. The contract message text has to exist before the parity test (task 5.3)

- Task 5.3 pins client text to the "contract message template". That template is only written in task 8.2.
- Move the contract and spec edits (8.1, 8.2) to before section 2 or alongside it. Doing so is consistent with this spec-first workflow: the 409 template, the response fields and the audit shapes are interface definitions that section 5 and the tests consume.
- Treat docs 8.3 to 8.6 as trailing, but make 8.1 and 8.2 prerequisites.

## Reordering (non-blocking but recommended)

### R1. Merge gate 5.5 is in the wrong place

- It gates the merge, not the frontend work. It also covers the admin constants in 6.1, which come after it numerically.
- Move it to a final gate section after 9, or fold it into 9.1. The tasks that produce the strings (5.4 and 6.1) must come first, and sign-off should be asked for once they are drafted.
- Task 5.4 does not say where the two screen line strings are defined (spec, constants file or inline). Pin that in 5.4 so sign-off has an artifact to review.

### R2. Task 6.2 is a forward reference and a duplicate of 8.1

- Task 6.2 says "see 8.1". Merge it into 8.1. Task 6.1 (the constants plus their test pins) stands alone and can move early. It depends on nothing, and doing it first removes a stale-text window.

### R3. Task 1.2 is a statement, not work

- "`planDefaultRestore` is NOT changed" is a constraint. Fold it into 1.1c as an acceptance note, and into the 7.9 guard, or add a check that the shared planner file has no diff.

### R4. Task 2.5 duplicates classifier behaviour

- The retired, missing, foreign and anomalous fallbacks are decided by the classifier (1.1a). Task 2.5 is therefore a test of the classifier, not separate route work. Merge it into 1.1a's tests, plus the route assertions in 7.4.

### R5. Task 2.6 (timing floor on the thrown path) can land first

- It is independent of the helper. Land it before the new template read, so no commit adds the extra query on an un-floored error path. This is the timing-oracle concern in D10a/S6.
- Then 7.7 and 7.9 can test the floor as the template read is added.

### R6. The A1 structural guard (7.10) should land with the code it polices

- Place it immediately after the single and bulk UPDATE tasks (2.3 and 3.2), not at the end. The allowlist names the restore functions, so it needs their final names.
- Check that the 1.1 helper module is not flagged. D8(c) depends on that.
- The #216 scanner must stay green unchanged. State that as an acceptance check in 2.3 and 3.2, not only in 7.9.

### R7. The threat-model amendment (8.7) should precede merge review

- Ingrid's checkpoint concerns the new trust edge. 8.7 documents a design decision (D23) and does not depend on the code. Do it early, alongside 8.1 and 8.2, so the checkpoint reviews it before implementation, not after.

## Other splits

- **3.1 and 3.2 together are large.** Split task 3.2 (the five-array `unnest` UPDATE) from the rest. It is the highest-risk statement: NULL description handling, the `rows.length` guard, and one shape for all classes. Give it its own commit and its own integration test, ahead of 3.1's wiring.
- **7.8 is three tasks.** The audit shape pin, the log scan for seeded text, and the injected-rollback path are different harnesses. The seeded-text scan needs fixtures that 7.2 to 7.4 would also use. Split the shape pin, which belongs with 2.4 and 3.3, from the text scan, which stays in the test section.
- **5.4** mixes a single-restore line and a bulk keyed structure. Split them. The single line follows the `bulkResult` pattern, and the bulk line adds the keyed-by-topicId structure.

## Missing tasks

1. **Deploy ordering and mixed-version rollout.**
   - Backend and frontend ship in different containers. The shared types make the new fields required and the client uses no `?? []`.
   - If the new frontend reaches users before the new backend, `appliedName` is undefined. The planner and the confirm dialog then run on undefined names.
   - Add a task and a PR-body note: release backend first, or in the same rollout. It should also state whether the old frontend tolerates the new response fields (it should, since fields are additive).
2. **Spec validation.** The proposal lists a new capability and four modified ones, but no task runs `openspec validate` or ensures the delta specs exist and match the tasks. Add a closing task.
3. **Operational signal for the anomaly warning.** Task 1.1 emits the operator warning, but nothing documents it for the runbook, such as the log key and the response to a template row going bad. Ingrid requires a basic runbook note for foreseeable failure scenarios. Extend 8.5. It is not conditional on behaviour text changing, because it adds a new operator-visible signal. Also record the fail-closed template-read behaviour there (restore errors rather than serves a stale copy).
4. **Real-Postgres test harness check for 7.11.** The "run once before merge" test assumes a harness for alternating the template row concurrently. Confirm the harness exists, or add a task for it. A test with no harness cannot run.

## Recommended order

1. Prerequisites. 0.1 locate and extract the validator. 0.2 shared types (old 5.1). 8.1, 8.2 and 8.7 (contract, spec and threat model). 6.1 constants and pins. 2.6 timing floor.
2. Helper. 1.1a classifier with its tests. 1.1b template read. 1.1c restore wrapper.
3. Single restore (2.1 to 2.5), each with its tests and mock fixes. The A1 guard (7.10) follows 2.3.
4. Bulk restore. 3.2 UPDATE, then 3.1 and 3.3, with tests.
5. Lists. 4.1 (independent, can run in parallel with section 3) and 4.2 (depends on 1.1a/1.1b).
6. Frontend. 5.2 (needs 4.2), 5.3 (needs 8.2 and 2.2), 5.4 (needs 2.4 and 3.3), with tests (7.14).
7. Cross-cutting tests. 7.5 to 7.9 and 7.11.
8. Remaining docs (8.3 to 8.6). The deploy-order task. Spec validation. PR body (section 9). Final merge gate (old 5.5), which also covers the 6.1 text.

## What is right and should stay

- The planner is unchanged and fed applied names, so both callers cannot drift.
- Two statements, not `UPDATE ... FROM template`, which keeps the #216 scanner green. The constraint is explicit in D8(c).
- The fail-closed behaviour on a template read error (D10a) and the explicit "no lock" decision on the template read (D8).
- Single-restore ordering inside the lock (D8a) is clear, and the pre-lock fast path stays.
