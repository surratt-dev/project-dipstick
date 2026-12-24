# Tasks review (Business Analyst, Marcus Delgado): reconcile-topic-text-limits (#326)

Scope: tasks.md against proposal.md (capabilities, AC-1..AC-12 table), the five spec deltas, and the acceptance criteria of issue #326.

## Verdict

**Approve with minor changes.** Every capability, every AC row and nearly every delta scenario traces to a task. Nothing structural is lost in translation. I found no blocking gaps. There are 3 small gaps worth closing (G1-G3), a handful of precision nits, and two traceability items about #326 itself.

## 1. Capability coverage

| Capability (proposal) | Tasks | Result |
|---|---|---|
| add-custom-topic | 1.1/1.1b, 2.1, 2.1b, 2.2, 4.1, 4.2, 4.2b | Covered |
| admin-default-topic-maintenance (invariant, constants source) | 1.2, 2.3, 2.5, 2.6, 2.7 | Covered |
| restore-at-current-default-wording (2 MODIFIED reqs) | 2.4, 4.3, 4.4, 4.5, 4.5b, 5.3 | Covered |
| default-topic-provisioning | 4.6 | Covered, test-only (see N1) |
| topic-management-screen | 3.1-3.3, 4.7 | Covered, see G1 and G2 |
| Docs: REST contract, deployment.md, threat model | 5.1, 5.2, 5.4, 5.5 | Covered (threat model is in tasks but not in the proposal's Docs list, see N5) |

## 2. AC-1..AC-12

AC-1 (1.2), AC-2 (2.1, 4.1), AC-3 (4.1), AC-4 (2.4, 4.3), AC-5/AC-12 (2.4, 4.4), AC-6 (2.1, 4.2, 4.7), AC-7 (4.6), AC-8/10/11 (3.2, 4.7), AC-9 (2.2, 2.5, 4.2). All AC rows are covered. AC-9 carries one half-gap: see G3.

## 3. Gaps (worth fixing before implementation)

- **G1. Focus management on over-limit submit has no test and no task text.** Both the screen delta ("SHALL move focus per the submit rule") and the scenario "An over-limit description blocks submission" assert that focus moves to the first failing field and that entered values are kept. 3.2 and 4.7 say "block submit" and "inline error" only. Add to 4.7: focus lands on the first failing field in form order (Name 101 plus Prompt 501 together focuses Name), and values are unchanged.
- **G2. The server-422 mapping on the Add form has no test.** The submit requirement says a `422` with `error.field` of `firstSessionDescription` shows "Keep the description to 800 characters or fewer." and the server `error.message` is never shown. 3.3 rewrites `SERVER_FIELD_MESSAGES`, but 4.7 does not test the mapping, and the old copy was 500. Add a case for description 422 to 4.7, or name it in the "existing tests to update" note. The same applies to "request carries the trimmed name/prompt and a whitespace-only description as `null`". Please confirm the existing tests cover these, or add them.
- **G3. "The failing value SHALL NOT be logged" for Add has no test.** 4.2 asserts the 422 message does not echo the value. 2.1b says never logged. Only restore (4.5b) has a log/audit scan. The add-custom-topic requirement states the no-log rule normatively, so give it a test (801-code-point description with a distinctive string, then scan captured logs), or mirror 4.5b.

## 4. Precision nits (fold into existing tasks)

- **N1.** Provisioning scenarios say the 800-code-point description and the 400-emoji prompt are copied. 4.6 covers it. No production code changes in that path, so state in 4.6 that it is a characterization test (expected green with no code change). Otherwise an implementer will hunt for code to change.
- **N2.** 4.4 does not say "single and bulk" for padded template name/prompt, but the delta scenario requires both. Add it. Note also that the "Audit carries no text" delta scenario scans for name, prompt and description; 4.5b only seeds a description. Seed all three distinctive strings.
- **N3.** 4.5 "a warning" should read "a warning with field names only and no topic text" (the delta wording).
- **N4.** The admin delta scenario "800 accepted by maintenance, stored trimmed, as before" and the add delta "legacy rows not rewritten" have no explicit test. Both are characterization points. One line each in 4.x or an explicit "covered by existing test X" would close them. The 80/100 counter threshold and the 79 "no counter" cases are also only implicit in 4.7 (it lists 640/800).
- **N5.** 5.4 (threat model) and the structural-test re-runs (2.7) appear in tasks but not in the proposal's Impact/Docs list. Add the threat model file to the proposal's Docs line so reviewers of the PR see the same scope.

## 5. Issue #326 acceptance criteria

| #326 AC / proposed item | Covered by | Note |
|---|---|---|
| One documented limit per field; team/template relationship explicit in specs | Admin delta, 5.3 | OK. Check 5.3 also verifies the relationship wording appears in `add-custom-topic` main spec after sync |
| Limits defined once in code, consumed by backend, frontend and contract | 1.1, 2.1-2.3, 3.1, 3.3, 5.1 | OK |
| Restore cannot write text that Add/edit would reject, or exception documented and tested | Invariant (1.2), 2.4, 4.3, 4.5 | OK |
| Restore writes trimmed name and prompt | 2.4, 4.4 | OK |
| Tests listed: restore of 800 description | 4.3 | OK |
| Tests listed: restore of padded template name | 4.4 | OK |
| Tests listed: **edit** of a team topic holding an over-limit copied description | 4.8 "no test for team edit (none exists)" | Rationale is sound, but #326 asks for it and its Conflict 1 says "whether editing such a topic then fails is not yet verified". The task should record that verification as a fact: no team edit route or UI exists (cite the file/route grep), so the question is moot. Put that in the PR note or the issue closing comment so #326's open question is visibly answered |
| Solution 2: "a test asserting the specs and constants agree for each field" | Only the constants-vs-constants invariant (1.2) and the manual grep in 5.3 | **Not covered, and not listed in the dispositions as declined.** Either add a lightweight test (the spec limits are prose, so likely a docs-grep test is too brittle) or record the decision: the invariant test plus the 2.5 grep gate is the chosen substitute. Recommend recording the decision in 5.5 / the PR note |
| Solution 5: optional DB CHECK | Non-goal, follow-up | Declined with reason. OK |
| Option (c) / "unchanged over-length description on edit" | N/A | Moot because option (b) was chosen and no edit exists |
| Conflict 2: "confirm whether this can occur in practice; if not, add test" | 4.4 (direct DB insert) | OK, and the delta scenario states the admin path trims, so the test is the assertion the issue asked for |

## 6. Follow-ups and close-out

- Proposal lists four backlog follow-ups (DB CHECK, team-side edit, surfacing `anomalous`, in-session display requirement) and states none is a task. Nothing creates the backlog issues, so they can silently vanish when the change archives. Add a one-line task (5.6): file the four backlog issues and link them in the PR, or state they already exist. Note the display-safety "forward requirement" in particular is only recorded in the proposal and D8.
- Add to the PR note (5.5): "Closes #326"; the decisions on #326's open choices (option (b), DB CHECK deferred, no edit path so edit test not applicable, spec-vs-constant test replaced by the invariant test).
- Sync/archive is the pipeline's job, but 5.3 depends on it ("After sync"). Make clear in the task that it runs after the delta sync, not before.

## 7. Overall

The task list is faithful to the requirements. The residual items are small test-coverage and traceability additions; none changes scope or size. After G1-G3 and the #326 traceability notes, I am comfortable this is ready to implement.
